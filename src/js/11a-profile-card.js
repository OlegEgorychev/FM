/* =========================================================
   PLAYER PROFILE CARD (v1.5) — "PLAYER_INFO.EXE"
   Right-click any player (roster rows, pitch tokens, Notebook cards) or press [i] in a roster.
   Shows only OBSERVABLE data: energy, role, season totals, the coach's last note.
   Hidden attributes (1–20) are never rendered.
   ========================================================= */
class ProfileCard {
  constructor(ui) {
    this.ui = ui;
    this.id = null;
    this.layer = document.getElementById('pinfo-layer');
    this.body = document.getElementById('pinfo-body');
    this.lastSig = '';
    document.getElementById('pinfo-x').addEventListener('click', () => this.close());
    document.getElementById('pinfo-ok').addEventListener('click', () => this.close());
    document.getElementById('pinfo-office').addEventListener('click', () => this.ui.callIntoOffice(this.id));   // v2.5
    document.getElementById('pinfo-talk').addEventListener('click', () => this.ui.haveWord(this.id));   // v3.25: [ Have a word ] (1 AP)
    document.getElementById('pinfo-cut').addEventListener('click', () => this.ui.campCutAsk(this.id));   // v3.31: "Don't come any more"
    this.body.addEventListener('click', e => {   // v3.0: coach's assignment (visual tag + exclusive duties)
      const t = e.target.closest('[data-postag]'), d = e.target.closest('[data-duty]');
      if (!t && !d) return;
      const s = this.ui.state;
      if (t) s.setPosTag(this.id, t.dataset.postag);
      else if (this.ui.assignDuty(d.dataset.duty, this.id)) return;   // v3.8: the armband opens a dialogue (profile closes)
      this.lastSig = '';
      this.ui.renderAll();
      this.render();
    });
    this.layer.addEventListener('mousedown', e => { if (e.target === this.layer) this.close(); });
    this.layer.addEventListener('contextmenu', e => { e.preventDefault(); if (e.target === this.layer) this.close(); });
    document.addEventListener('keydown', e => {
      if (!this.isOpen || e.key !== 'Escape') return;
      e.preventDefault(); e.stopImmediatePropagation(); this.close();
    }, true);
  }
  get isOpen() { return !this.layer.hidden; }

  /** Our academy kid, or (during a match) an opponent from the engine. */
  resolve(id) {
    const own = this.ui.state.player(id);
    if (own) return { p: own, own: true };
    const eng = this.ui.engine;
    const opp = eng?.sides[1].all?.find(p => p.id === id) || eng?.sides[1].players.find(p => p.id === id);
    return opp ? { p: opp, own: false } : null;
  }

  open(id) {
    if (this.ui.modalLock || !this.resolve(id) || this.ui.modal.isOpen || this.ui.events?.view.isOpen) return;   // v2.7: never under a dialogue
    this.id = id;
    this.lastSig = '';
    this.render();
    this.lastFocus = document.activeElement;
    this.layer.hidden = false;
    document.getElementById('pinfo-ok').focus();
  }
  close() {
    if (!this.isOpen) return;
    this.layer.hidden = true;
    this.id = null;
    this.ui.tutorial?.refresh('profile');   // v3.31
    if (this.lastFocus && document.contains(this.lastFocus)) this.lastFocus.focus();
  }
  /** Called on every engine update: cheap signature check, re-render only when something visible changed. */
  tick() { if (this.isOpen) this.render(); }

  render() {
    const r = this.resolve(this.id);
    if (!r) { this.close(); return; }
    const { p, own } = r, ui = this.ui, s = ui.state, eng = ui.engine;
    const live = eng?.stats.get(p.id) && !eng.finished ? eng.stats.get(p.id) : null;
    const energy = Math.round(eng?.energy?.get(p.id) ?? p.energy ?? 100);
    const sig = [L.code, s.camp ? [s.squad.length, s.camp.games.length, s.camp.open, s.phase, s.today?.date].join() : '', energy,   // v3.31: + the camp
       JSON.stringify(live), own && JSON.stringify(s.seasonOf(p.id)), own && JSON.stringify(p.roles), own && p.flags.join(), s.budget, own && p.injuryDays, own && p.suspensionMatches, own && p.awayDays, s.ap, own && p.tag, own && JSON.stringify(s.duties), own && Math.round(p.dyn.morale), own && ui.officeBlock(p.id), own && JSON.stringify(p.bondNotes || []), own && ui.talkBlock(p.id), own && s.twinsKnown(p)].join('|');
    if (sig === this.lastSig) return;
    this.lastSig = sig;

    const season = own ? s.seasonOf(p.id) : null;
    const pct = (ok, fail) => (ok + fail ? Math.round(ok / (ok + fail) * 100) : null);
    const cell = (v, r) => `<td style="${rateStyle(r)}">${v}</td>`;
    const rows = st => [
      [L.t('pi.apps'), st.apps ?? (st === live ? 1 : 0)],
      [L.t('pi.goals'), st.goals],
      [L.t('pi.assists'), st.assists ?? 0],
      [L.t('pi.shots'), `${st.shots} <small>(${L.t('pi.onTarget', { n: st.onTarget })})</small>`],
      [L.t('pi.tackles'), `${st.tackles} <small>/ ${st.tackles + st.tacklesLost}</small>`, pct(st.tackles, st.tacklesLost)],
      [L.t('pi.passAcc'), pct(st.passOk, st.passFail) == null ? '—' : pct(st.passOk, st.passFail) + '% <small>(' + st.passOk + '/' + (st.passOk + st.passFail) + ')</small>', pct(st.passOk, st.passFail)],
      [L.t('pi.cards'), `${st.yellow ?? 0} <small>/ ${st.red ?? 0}</small>`],   // v3.0
      ...(p.position === 'GK' || st.saves ? [[L.t('pi.saves'), st.saves]] : []),
    ];
    const base = season || MatchEngine.blankStats();
    const sRows = rows(base), lRows = live ? rows(live) : null;
    const table = `<table class="pi-stats"><thead><tr><th></th><th>${L.t(own ? 'pi.season' : 'pi.na')}</th>${live ? `<th class="live">${L.t('pi.today')}</th>` : ''}</tr></thead><tbody>`
      + sRows.map((row, i) => `<tr><th>${row[0]}</th>${own ? cell(row[1], row[2]) : '<td>—</td>'}${live ? cell(lRows[i][1], lRows[i][2]) : ''}</tr>`).join('')
      + '</tbody></table>';

    let roleHtml, noteHtml;
    if (own) {
      const roles = rolesOf(p);   // v3.19: up to two roles, "PLAYMAKER ●●○"
      roleHtml = (roles.length ? `${L.t('pi.roleLbl')} ` + roles.map(r => `${ui.tagChip(r.id, p.id, false)}<small>${esc(L.tagDesc(r.id))}</small>`).join('')
        : `<span class="pi-none">${L.t('pi.noRole')}</span>`) + ui.flagChips(p);
      const n = s.coachNotes?.[p.id];
      noteHtml = n
        ? `<div class="pi-note-h">${L.t(n.fr ? 'pi.noteFromFr' : 'pi.noteFrom', { n: n.md, o: esc(L.team(n.opp || '')) })}</div><p>${esc(n.keys.filter(k => k in I18N.en).map(k => k === 'note.role' ? L.t(k, { r: L.tag(n.role) }) : L.t(k)).join(' '))}</p>`
        : `<p class="pi-none">${L.t('pi.noNote')}</p>`;
    } else {
      roleHtml = `<span class="pi-none">${L.t('pi.scout')}</span>`;
      noteHtml = `<p class="pi-none">${L.t('pi.oppNote')}</p>`;
    }
    const where = !own ? L.t('pi.opponent')
      : eng && !eng.finished ? (eng.sentOff.has(p.id) ? L.t('lr.sent') : eng.subbedOff.has(p.id) ? L.t('lr.off')
        : eng.sides[0].players.includes(p) ? L.t('lr.onPitch') : L.t('lr.bench'))
      : s.isStarter(p.id) ? L.t('pi.starter') : L.t('team.onBench');
    const tired = energy < ENERGY.TIRED;

    this.body.innerHTML = `
      <div class="pi-left">
        <span class="portrait xl">${p.portraitSvg}</span>
        <dl class="pi-kv">
          <dt>${L.t('pi.name')}</dt><dd><b>${esc(L.name(p.name))}</b></dd>
          <dt>${L.t('pi.number')}</dt><dd>#${p.number ?? '—'}</dd>
          <dt>${L.t('pi.age')}</dt><dd>${p.age}</dd>
          <dt>${L.t('pi.height')}</dt><dd>${L.t('pi.cm', { n: p.bio.height })}</dd>
          <dt>${L.t('pi.weight')}</dt><dd>${L.t('pi.kg', { n: p.bio.weight })}</dd>
${own ? '' : `          <dt>${L.t('pi.pos')}</dt><dd><span class="pos ${p.position}">${L.pos(p.position)}</span></dd>`}
          <dt>${L.t('pi.status')}</dt><dd>${where}</dd>
          ${own && s.camp?.open ? (() => { const a = s.campAvg(p.id); return `<dt>${L.t('camp.pi.lbl')}</dt><dd><span class="camp-chip">${L.t('camp.chip')}</span> <small>${a.n ? L.t('camp.pi.games', { n: a.n, a: a.avg.toFixed(1) }) : L.t('camp.pi.none')}</small></dd>`; })() : ''}
          ${own && !p.available ? `<dt>${L.t('pi.avail')}</dt><dd class="pi-out">${ui.statusBadge(p)} ${esc(L.t('st.' + p.unavailableReason, { n: { inj: p.injuryDays, sus: p.suspensionMatches, home: p.awayDays }[p.unavailableReason] ?? '' }))}</dd>` : ''}
        </dl>
      </div>
      <div class="pi-right">
        <fieldset><legend>${L.t('pi.energy')}</legend>
          <div class="energy ${ui.energyClass(energy)}"><i style="width:${energy}%"></i><span>${energy}%${tired ? ' ×' + fatigueMult(energy).toFixed(2) : ''}</span></div>
        </fieldset>
        ${own ? `<fieldset><legend>${L.t('pi.morale')}</legend>
          <div class="energy morale ${ui.energyClass(Math.round(p.dyn.morale))}"><i style="width:${Math.round(p.dyn.morale)}%"></i><span>${Math.round(p.dyn.morale)}%</span></div>
        </fieldset>
        <fieldset class="pi-assign"><legend>${L.t('pi.assign')}</legend><div class="pa-wrap">
          <div class="pa-row"><span class="pa-lbl">${L.t('pi.assignPos')}</span>${['GK', 'DEF', 'MID', 'FWD'].map(t => `<button type="button" class="pa-btn${p.tag === t ? ' on' : ''}" data-postag="${t}" aria-pressed="${p.tag === t}">${L.t('tag.pos.' + t)}</button>`).join('')}</div>
          <div class="pa-row"><span class="pa-lbl">${L.t('pi.assignDuty')}</span>${Object.keys(DUTIES).map(d => { const holder = s.duties[d], mine = holder === p.id, other = holder && !mine ? s.player(holder) : null;
            return `<button type="button" class="pa-btn duty${mine ? ' on' : ''}" data-duty="${d}" aria-pressed="${mine}" title="${esc(other ? L.t('pi.dutyHeld', { n: L.name(other.name) }) : L.t('duty.' + d + '.d'))}">${L.t('duty.' + d)}${other ? ` <small>(${esc(squadName(other, this.ui.state.squad))})</small>` : ''}</button>`; }).join('')}</div>
        </div></fieldset>` : ''}
        <fieldset><legend>${L.t('pi.tags')}</legend><div class="pi-role">${roleHtml}</div></fieldset>
        <fieldset><legend>${L.t('pi.stats')}</legend>${table}</fieldset>
        <fieldset class="pi-note"><legend>${L.t('nb.coachNote')}</legend>${noteHtml}</fieldset>
        ${own ? ui.squadBondsBlock(p) : ''}
        ${own ? ui.cluesBlock(p) : ''}
      </div>`;
    document.getElementById('pinfo-status').textContent = L.t('pi.status.bar');
    const ob = document.getElementById('pinfo-office');   // v2.5: [ CALL INTO OFFICE ] (1 action point)
    ob.hidden = !own;
    const blk = own ? ui.officeBlock(p.id) : null;   // v3.2: only when he is at the club, and only with an AP
    ob.disabled = !!blk;
    ob.innerHTML = blk ? L.t(blk + '.btn') : L.t('office.btn', { n: s.ap });
    ob.title = L.t(blk || 'office.btnTip');
    const tb = document.getElementById('pinfo-talk'), tblk = own ? ui.talkBlock(p.id) : null;   // v3.25: [ Have a word ] — 1 AP, once a week per kid
    tb.hidden = !own || !s.bonds;
    tb.disabled = !!tblk;
    tb.innerHTML = tblk === 'btalk.cooldown' ? L.t('btalk.btnCd') : tblk === 'office.blk.absent' || tblk === 'office.blk.notHere' ? L.t(tblk + '.btn') : L.t('btalk.btn', { n: TALK.AP });
    tb.title = L.t(tblk || 'btalk.btnTip');
    const cb = document.getElementById('pinfo-cut'), camp = own && !!s.camp?.open;   // v3.31: the camp cut (0 AP)
    cb.hidden = !camp;
    if (camp) {
      const live = eng && !eng.finished, cblk = live ? 'camp.cutNo.live' : s.campCutBlock(p.id);
      cb.disabled = !!cblk;
      cb.innerHTML = L.t('camp.cut.btn');
      cb.title = cblk ? L.t(cblk, { m: CAMP.MIN }) : L.t('camp.cut.btnTip');
    }
    this.ui.tutorial?.refresh('profile');
  }
}
