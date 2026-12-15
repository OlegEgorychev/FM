/* =========================================================
   v1.8 — DEBUG.EXE (developer mode, Win98 "Registry Editor" look)
   Tab DATABASE: every hidden + visible attribute of every academy kid as raw numbers (sortable).
   Tab GOD MODE: test cheats (energy, morale & sharpness, one-shot Force Win).
   This is the ONLY place where the hidden 1–20 skills are ever rendered.
   ========================================================= */
class DebugConsole {
  /** Column spec: g = group header, h = short header, v = value getter, s = scale for heat colours. */
  static COLS = (() => {
    const c = [];
    const add = (g, h, v, s = null, t = '') => c.push({ g, h, v, s, t });
    add('ID', '#', p => p.number); add('ID', 'NAME', p => p.name); add('ID', 'ARCH', p => p.archetype, null, 'v3.0 hidden generated role (shapes the hidden stats only)'); add('ID', 'TAG', p => p.tag || '—', null, 'coach\'s visual tag');
    add('BIO', 'AGE', p => p.bio.age); add('BIO', 'HT', p => p.bio.height, null, 'height, cm'); add('BIO', 'WT', p => p.bio.weight, null, 'weight, kg');
    add('BIO', 'FT', p => p.bio.strongFoot, null, 'strong foot'); add('BIO', 'WF', p => p.bio.weakFoot, 5, 'weak foot 1-5');
    const short = { acceleration: 'ACC', speed: 'SPD', agility: 'AGI', strength: 'STR', baseStamina: 'STA',
      firstTouch: 'FTC', dribbling: 'DRI', passing: 'PAS', crossing: 'CRO', shooting: 'SHO', tackling: 'TCK', goalkeeping: 'GKP',
      positioning: 'POS', vision: 'VIS', decisions: 'DEC', passion: 'PSN', discipline: 'DSC', composure: 'CMP' };
    for (const g of ['physical', 'technical', 'tactical', 'psych'])
      for (const k of ATTR_GROUPS[g]) add(g.toUpperCase(), short[k], p => p[g][k], 20, k);
    add('PSYCH', 'ROOM', p => p.psych.potential, 10, 'v3.12 growth room 1-10: points every skill can gain above its start (max 20)');
    add('PSYCH', 'GEM', p => { const g = (typeof YAM !== 'undefined' && (YAM.game?.camp?.gems || YAM.game?.draft?.camp?.gems)) || {}; return g.loud === p.id ? 'loud' : g.quiet === p.id ? 'quiet' : '—'; }, null,
      'v3.31 camp gems: loud (best current fit, growth room 4–6) / quiet (13, room 9–10, average skills) — seeded, never shown in the game');
    add('PSYCH', 'GAIN', p => Object.values(p.gains || {}).reduce((a, b) => a + b, 0), null, 'v3.12 total points gained in training');
    add('PSYCH', 'CAPT', p => L.t('dbg.cap.' + (p.captainTrait || 'normal')), null, 'v3.7 hidden captain trait: leader (rally +morale) / anxious (stress, may break down) / normal');
    add('PSYCH', 'LDR', p => p.leadership, 20, 'v3.8 hidden leadership 1-20 (≥14 leader, ≤7 anxious): armband reactions, captain initiatives, resignation');
    add('PSYCH', 'WLTH', p => p.wealth || '—', null, 'v3.15 hidden family wealth rich / middle / poor (seeded by id): fee payments, Rich Kid\'s Dad, Torn Boots');
    add('DYNAMIC', 'CON', p => Math.round(p.dyn.condition), 100, 'condition (energy)');
    add('DYNAMIC', 'SHP', p => Math.round(p.dyn.sharpness), 100, 'sharpness (match tone); < 50 → technical −2');
    add('DYNAMIC', 'MOR', p => Math.round(p.dyn.morale), 100, 'morale');
    for (const k of Object.keys(COMPOSITE)) add('ENGINE', { Pass: 'PAS*', Mark: 'MRK*', Dribble: 'DRB*', Speed: 'PAC*', Tackle: 'TKL*', Shoot: 'SHT*', Save: 'SAV*', Motor: 'MOT*' }[k], p => +p.rating(k).toFixed(1), 20, 'composite ' + k + ' = ' + Object.keys(COMPOSITE[k]).join('+'));
    add('ENGINE', 'OVR', p => +p.overall.toFixed(1), 20, 'hidden overall (position composites) — v1.9 "worst player"');
    add('ENGINE', 'MOOD', p => +p.moodBonus.toFixed(1), null, 'morale × passion roll bonus');
    add('ENGINE', 'ROLES', p => rolesOf(p).map(r => `${r.id}:${r.level} ${roleFits(p, r.id) ? 'fit' : 'MISFIT'}`).join(' · ') || '—', null,
      'v3.19 roles id:level + whether the hidden truth (trueSignals) backs it; BAN = banished from his REVIEW.EXE this season');
    add('ENGINE', 'BAN', p => (p.banned || []).join(' ') || '—', null, 'v3.19 roles banished from his REVIEW.EXE this season');
    add('ENGINE', 'FIT', p => trueSignals(p).join(' '), null, 'v3.18/v3.19 hidden true signals (pass duel solo run screen finish)');
    add('ENGINE', 'INJ', p => p.injuryDays || 0, null, 'v2.2 injury: calendar days left');
    add('ENGINE', 'SUS', p => p.suspensionMatches || 0, null, 'v2.2 suspension: matches left');
    add('ENGINE', 'HOME', p => p.awayDays || 0, null, 'v2.3 kept at home by a parent: days left');
    add('ENGINE', 'TRN-SKIP', p => Math.round(arrivalSkipChance(p) * 100), null, 'v2.6 chance (%) to skip a training / the locker room (from discipline); v3.21: renamed from SKIP%');
    add('ENGINE', 'ABS', p => p.absentToday || '—', null, 'v2.6 absent today');
    add('ENGINE', 'FLAGS', p => (p.flags || []).join(' ') || '—', null, 'v1.9 story flags');
    const gs = () => window.YAM?.game;   // v3.25 bonds (the state is read live)
    add('BONDS', 'BONDS', p => { const l = gs()?.bondsOf(p.id) || []; return `${l.filter(x => x.v >= 20).length}/${l.filter(x => x.v <= -20).length}`; }, null, 'v3.25 friends (v ≥ 20) / rivals (v ≤ −20) in the squad');
    add('BONDS', 'OPEN', p => gs()?.bonds ? +gs().openness(p).toFixed(2) : '—', 1, 'v3.25 hidden openness in a talk (0.1–0.9)');
    add('BONDS', 'YARD', p => { kidRoots(p); return `${p.yard}/${p.school}`; }, null, 'v3.25 hidden yard (0–4) / school (0–2)');
    add('BONDS', 'TWIN', p => p.twinId ? `${p.twinId}${gs()?.twinsKnown(p) ? '' : ' MIX'}` : '—', null, 'v3.25 twin brother id; MIX = the coach still mixes them up');
    return c;
  })();

  constructor(ui) {
    this.ui = ui;
    this.tab = 'db';
    this.sort = { i: 2, dir: 1 };
    this.msg = '';
    this.layer = document.getElementById('debug-layer');
    this.body = document.getElementById('debug-body');
    document.getElementById('btn-debug').addEventListener('click', () => this.open());
    document.getElementById('debug-x').addEventListener('click', () => this.close());
    document.getElementById('debug-ok').addEventListener('click', () => this.close());
    this.layer.addEventListener('mousedown', e => { if (e.target === this.layer) this.close(); });
    this.layer.querySelectorAll('[data-dtab]').forEach(b => b.addEventListener('click', () => { this.tab = b.dataset.dtab; this.msg = ''; this.render(); }));
    this.body.addEventListener('change', e => { if (e.target.id === 'dbg-st-kid') { this.stKid = e.target.value; this.render(); } });   // v3.32
    this.body.addEventListener('click', e => {
      const th = e.target.closest('th[data-col]');
      if (th) { const i = +th.dataset.col; this.sort = { i, dir: this.sort.i === i ? -this.sort.dir : 1 }; this.render(); return; }
      const lg = e.target.closest('[data-log]');   // v3.26: match log export (was in MATCH_SUMMARY.EXE)
      if (lg) { this.exportLog(lg.dataset.log); return; }
      const sn = e.target.closest('[data-sfx-test]');   // v3.31.2: sound test (plays even the reserved cues)
      if (sn) { Sfx.play(sn.dataset.sfxTest, { now: true }); return; }
      const b = e.target.closest('[data-cheat]');
      if (b) this.cheat(b.dataset.cheat);
    });
    document.addEventListener('keydown', e => {
      if (!this.isOpen || e.key !== 'Escape') return;
      e.preventDefault(); e.stopImmediatePropagation(); this.close();
    }, true);
  }
  get isOpen() { return !this.layer.hidden; }
  open() { if (this.ui.modal.isOpen || this.ui.modalLock) return; this.ui.profile.close(); this.msg = ''; this.render(); this.layer.hidden = false; document.getElementById('debug-ok').focus(); }
  close() { this.layer.hidden = true; }

  heat(v, s) {
    if (s == null || typeof v !== 'number') return '';
    const r = v / s;
    return r >= 0.75 ? 'hi' : r >= 0.55 ? 'gd' : r <= 0.3 ? 'lo' : '';
  }

  render() {
    if (!this.layer) return;
    this.layer.querySelectorAll('[data-dtab]').forEach(b => b.classList.toggle('on', b.dataset.dtab === this.tab));
    this.body.innerHTML = this.tab === 'db' ? this.dbHTML() : this.tab === 'story' ? this.storyHTML() : this.godHTML();
    document.getElementById('debug-status').textContent = this.msg
      || (this.tab === 'db' ? L.t('dbg.rows', { n: this.ui.state.squad.length, c: DebugConsole.COLS.length }) : this.tab === 'story' ? L.t('dbg.st.hint') : L.t('dbg.godHint'));
  }

  dbHTML() {
    const C = DebugConsole.COLS, { i, dir } = this.sort;
    const squad = [...this.ui.state.squad].sort((a, b) => {
      if (i === 2) return dir * ((POS_ORDER[a.archetype] - POS_ORDER[b.archetype]) || a.number - b.number);
      const x = C[i].v(a), y = C[i].v(b);
      return dir * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y)));
    });
    const groups = [];
    C.forEach(c => { const last = groups[groups.length - 1]; if (last && last.g === c.g) last.n++; else groups.push({ g: c.g, n: 1 }); });
    const head1 = groups.map(g => `<th colspan="${g.n}" class="grp g-${g.g.toLowerCase()}">${g.g}</th>`).join('');
    const head2 = C.map((c, k) => `<th data-col="${k}" title="${esc(c.t || c.h)}" class="${k === i ? (dir > 0 ? 'asc' : 'desc') : ''}">${c.h}</th>`).join('');
    const rows = squad.map(p => `<tr>${C.map(c => { const v = c.v(p); return `<td class="${this.heat(v, c.s)}">${esc(v)}</td>`; }).join('')}</tr>`).join('');
    const avg = C.map((c, k) => {
      if (k === 0) return `<td colspan="3">${L.t('dbg.avg')}</td>`;
      if (k < 3) return '';
      const vals = squad.map(c.v).filter(v => typeof v === 'number');
      return vals.length && c.s ? `<td>${(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)}</td>` : '<td></td>';
    }).join('');
    return `<p class="dbg-hint">${esc(L.t('dbg.dbHint'))}</p>${this.teamHTML()}
      <div class="dbg-scroll"><table class="dbg-table"><thead><tr>${head1}</tr><tr>${head2}</tr></thead>
      <tbody>${rows}</tbody><tfoot><tr>${avg}</tr></tfoot></table></div>`;
  }

  /** v3.21: team-level values — COH (the number the player never sees), the empty-week streak, and the Attention block
      (skimming metrics from state.stats.attention: clicks, first-button share, median time after the text, share under 0.5 s). */
  teamHTML() {
    const s = this.ui.state, w = s.weekState(), pc = v => v == null ? '—' : Math.round(v * 100) + '%';
    const row = which => { const a = s.attentionSummary(which), w0 = L.t('dbg.att.' + which);
      return a ? L.t('dbg.att.row', { w: w0, c: a.clicks, pw: which === 'season' ? L.t('dbg.att.pw', { n: a.perWeek.toFixed(1) }) : '', f: pc(a.first),
        m: a.median == null ? '—' : a.median.toFixed(2) + ' s', x: pc(a.fast) }) : L.t('dbg.att.none', { w: w0 }); };
    return `<div class="dbg-team" id="dbg-team"><span title="${esc(L.t('dbg.cohTip'))}"><b>${L.t('dbg.coh')}</b> <span id="dbg-coh">${Math.round(s.cohesion ?? COH.START)}</span> (${esc(L.t('coh.band.' + cohBand(s.cohesion)))})</span>
      <span>${esc(L.t('dbg.streak'))}: <b>${w.emptyStreak || 0}</b></span>
      ${s.bonds ? `<span title="v3.25 ATMOS = clamp((F − 1.5 × E) / squad × K): × (1 + ATMOS) on the weekly cohesion gain"><b>ATMOS</b> <span id="dbg-atmos">${s.atmos().toFixed(3)}</span></span>` : ''}
      <span class="dbg-att" id="dbg-att"><b>${esc(L.t('dbg.att'))}</b> · ${esc(row('week'))} &nbsp;|&nbsp; ${esc(row('season'))}</span></div>${this.bondsHTML()}`;
  }
  /** v3.25: every stored pair (v, root, cause, what the coach knows: band + source) + the twins. */
  bondsHTML() {
    const s = this.ui.state;
    if (!s.bonds) return '';
    const nm = id => esc(squadName(s.player(id), s.squad));
    const rows = Object.entries(s.bonds).filter(([k]) => k.split('|').every(id => s.player(id))).sort((a, b) => b[1].v - a[1].v).map(([k, e]) => {
      const [a, b] = k.split('|'), kb = s.knownBond(a, b);
      const open = e.open && e.open >= s.calendar.date ? '⚑ ' + e.open.slice(5) : '—';   // v3.27: skew, the open clash, the last clash
      return `<tr><td>${nm(a)}</td><td>${nm(b)}</td><td class="${e.v >= 20 ? 'hi' : e.v <= -20 ? 'lo' : ''}">${e.v}</td><td>${e.skew ? (e.skew > 0 ? '+' : '') + e.skew : '0'}</td><td>${e.root}</td><td>${e.cause || '—'}</td><td>${bondBand(e.v)}</td><td>${open}</td><td>${e.clash ? e.clash.slice(5) : '—'}</td><td>${kb ? kb.band + ' · ' + kb.source + (kb.confirmed ? ' ✓' : '') : '—'}</td></tr>`;
    }).join('');
    const keys = Object.keys(s.bonds).filter(k => k.split('|').every(id => s.player(id))).sort((x, y) => s.bonds[x].v - s.bonds[y].v);
    const cm = s.clashMeta(), force = `<div class="dbg-clash"><b>CLASHES</b> last ${cm.last || '—'} · fight ${cm.fight || '—'} · n ${(cm.n || []).length} · AP ${cm.ap || 0} · obligations ${s.obligations().map(o => o.kind + ':' + o.left).join(', ') || '—'}
      <span class="dbg-world"><select id="dbg-clash-pair" aria-label="pair">${keys.map(k => `<option value="${k}">${k.split('|').map(nm).join(' / ')} (${s.bonds[k].v})</option>`).join('')}</select>
      <select id="dbg-clash-ev" aria-label="event">${['clash', 'fight', 'blame', 'envy', 'pairreq', 'twinfight', 'fightmum'].map(id => `<option value="${id}">${esc(L.t('dbg.ev.' + id))}</option>`).join('')}</select>
      <button class="btn" type="button" data-cheat="clashforce">${L.t('dbg.clashForce')}</button></span></div>`;
    const tw = s.squad.filter(p => p.twinId && s.player(p.twinId) && p.id < p.twinId).map(p => `${nm(p.id)} + ${nm(p.twinId)} ${s.twinsKnown(p) ? '(told apart)' : '(MIX ' + TWINS.MIXUP + ')'}`).join(' · ');
    return `<details class="dbg-bonds" id="dbg-bonds"><summary><b>BONDS</b> — ${Object.keys(s.bonds).length} pairs${tw ? ' · twins: ' + tw : ''}</summary>
      ${force}<div class="dbg-scroll"><table class="dbg-pairs"><thead><tr><th>A</th><th>B</th><th>v</th><th title="v3.27: A (first id) sees v + skew, B sees v − skew">skew</th><th>root</th><th>cause</th><th>band</th><th title="v3.27 unresolved clash (×2) until">open</th><th>clash</th><th>coach knows</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
  }

  godHTML() {
    const on = !!this.ui.state.cheats?.forceWin, ev = this.ui.events.enabled;
    const btn = (id, label, desc, extra = '') => `<div class="dbg-cheat"><button class="btn${extra}" type="button" data-cheat="${id}">${label}</button><span>${desc}</span></div>`;
    return `<div class="dbg-god">
      ${btn('energy', L.t('dbg.energy'), L.t('dbg.energyD'))}
      ${btn('maxms', L.t('dbg.maxMs'), L.t('dbg.maxMsD'))}
      ${btn('force', L.t('dbg.force') + ` <b class="dbg-flag ${on ? 'on' : ''}">[${L.t(on ? 'dbg.forceOn' : 'dbg.forceOff')}]</b>`, L.t('dbg.forceD'), on ? ' armed' : '')}
      <div class="dbg-cheat dbg-log"><span class="dbg-logbtns"><button class="btn" type="button" id="dbg-csv" data-log="csv"${this.log ? '' : ' disabled'}>${L.t('ms.logCsv')}</button><button class="btn" type="button" id="dbg-json" data-log="json"${this.log ? '' : ' disabled'}>${L.t('ms.logJson')}</button></span><span>${esc(L.t('ms.logTip'))}</span></div>
      <hr class="dbg-hr">
      ${btn('autosim', L.t('dbg.autosim'), L.t('dbg.autosimD'))}
      ${btn('ap', L.t('dbg.ap'), L.t('dbg.apD'))}
      <div class="dbg-cheat"><span class="dbg-world"><select id="dbg-world" aria-label="${esc(L.t('dbg.world'))}"><option value="">${L.t('dbg.worldNone')}</option>${WORLD_EVENTS.map(e =>
        `<option value="${e.id}"${this.ui.state.worldEvent?.id === e.id ? ' selected' : ''}>${esc(L.t('world.name.' + e.id))}</option>`).join('')}</select>
        <button class="btn" type="button" data-cheat="world">${L.t('dbg.world')}</button></span><span>${L.t('dbg.worldD')}</span></div>
      ${btn('money', L.t('dbg.money') + ` <b class="dbg-flag">[${money(this.ui.state.budget)}]</b>`, L.t('dbg.moneyD'))}
      ${NARRATIVE_EVENTS.filter(e => e.when !== 'manual' && e.when !== 'bond' && e.id !== 'fightmum').map(e => btn('fire:' + e.id, L.t('dbg.fire', { e: L.t('dbg.ev.' + e.id) }), L.t('dbg.fireD'))).join('')}
      <div class="dbg-cheat dbg-snd"><span class="dbg-logbtns">${Sfx.names.map(n => `<button class="btn small" type="button" data-sfx="none" data-sfx-test="${n}">${n}</button>`).join('')}</span><span>${esc(L.t(Sfx.available ? 'dbg.sndD' : 'dbg.sndNone'))}</span></div>
      ${btn('events', L.t('dbg.events') + ` <b class="dbg-flag ${ev ? '' : 'on'}">[${L.t(ev ? 'dbg.forceOn' : 'dbg.forceOff')}]</b>`, L.t('dbg.eventsD'))}
      ${this.tutHTML()}
      <div class="dbg-queue"><b>EVENT_QUEUE</b> ${this.ui.state.eventQueue.length ? this.ui.state.eventQueue.map(q => `<code>${esc(q.id)} @ ${q.due}${q.matchDay ? ' (match day)' : ''}${q.from ? ' ← ' + esc(q.from) : ''}</code>`).join(' ') : '<i>empty</i>'}</div>
    </div>`;
  }

  /** v3.30: TUTORIAL_HINTS — shown or not, [ Reset tutorial ], newbie / veteran. */
  tutHTML() {
    const t = this.ui.state.tut, mode = t?.legacy ? 'legacy' : t?.mode || '—';
    const rows = TUTORIAL_HINTS.map(h => { const d = t?.seen?.[h.id]; return `<tr><td>${h.id}</td><td>${h.screen}</td><td>${h.mode}</td><td>${h.rule || '—'}</td><td>${h.prio}</td>
      <td class="${d ? 'hi' : ''}">${d ? (t.legacy ? 'legacy' : L.t('dbg.tutShown', { d })) : '—'}</td><td>${esc(L.t(h.text))}</td></tr>`; }).join('');
    return `<details class="dbg-tut" id="dbg-tut" open><summary><b>TUTORIAL</b> — ${L.t('dbg.tutMode')}: <b id="dbg-tut-mode">${mode}</b> · UNLOCKS ${UNLOCKS.length}</summary>
      <div class="dbg-cheat"><span class="dbg-logbtns"><button class="btn" type="button" data-cheat="tutreset">${L.t('dbg.tutReset')}</button>
        <button class="btn" type="button" data-cheat="tutmode:newbie">newbie</button><button class="btn" type="button" data-cheat="tutmode:veteran">veteran</button></span>
        <span>${L.t('dbg.tutD')}</span></div>
      <div class="dbg-scroll"><table class="dbg-pairs"><thead><tr><th>id</th><th>screen</th><th>mode</th><th>rule</th><th>prio</th><th>seen</th><th>text</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
  }

  /** v3.32: STORY — the rules (fired / count / dates / queued), "Why not" for the selected rule today (✓ / ✗ + the actual values),
      Fire now (no conditions, not a repeat), Reset fired, Go to date (Quick Sim fast-forward), the chronicle export, flags / counters / queue / scheduled. */
  storyHTML() {
    const s = this.ui.state, R = StoryRules, st = R.st(s), rules = R.rules;
    if (!this.stRule || !R.rule(this.stRule)) this.stRule = rules[0]?.id || null;
    const kid = s.player(this.stKid) ? this.stKid : s.squad[0]?.id || null; this.stKid = kid;
    const rows = rules.map(r => { const f = st.fired[r.id] || [], q = st.queue.some(x => x.id === r.id);
      return `<tr class="${r.id === this.stRule ? 'on' : ''}" data-cheat="st:sel:${esc(r.id)}" style="cursor:pointer"><td>${esc(r.id)}</td><td>${esc(r.name || '')}</td><td>${esc(r.trigger?.type || '')}</td>
        <td>${R.kindOf(r)}</td><td class="${f.length ? 'hi' : ''}">${f.length ? 'yes' : '—'}</td><td>${f.length}</td><td>${esc(f.slice(-3).join(' '))}</td><td>${q ? 'queued' : ''}</td></tr>`; }).join('')
      || `<tr><td colspan="8">${esc(L.t('dbg.st.none'))}</td></tr>`;
    let why = '';
    const r = this.stRule && R.rule(this.stRule);
    if (r) {
      const x = R.explain(s, r, { kid, a: kid, b: s.squad[1]?.id || null }), ok = v => v === null ? '' : v ? '<b class="dbg-ok">✓</b>' : '<b class="dbg-no">✗</b>';
      const lines = [
        `<li>${ok(x.trigger.today)} trigger: <code>${esc(x.trigger.text)}</code>${x.trigger.today === null ? ' — ' + esc(L.t('dbg.st.waits')) : ''}${x.trigger.fallback ? ' (fallback)' : ''}</li>`,
        `<li>${ok(x.repeat.ok)} repeat: ${esc(x.repeat.kind)} ${esc(x.repeat.why)}</li>`,
        `<li>${ok(x.limit)} ${esc(L.t('dbg.st.limit', { k: x.kind, n: x.kind === 'scene' ? st.today.scenes : st.today.notes, m: x.kind === 'scene' ? STORY_RT.MAX_SCENES_DAY : STORY_RT.MAX_NOTES_DAY }))}</li>`,
        x.queued ? `<li>${ok(false)} ${esc(L.t('dbg.st.queued'))}</li>` : '',
        ...x.cast.map(c => `<li>${ok(c.who != null)} cast <code>${esc(c.slot)} = ${esc(c.sel)}</code> → <b>${esc(c.who == null ? '—' : s.player(c.who) ? squadName(s.player(c.who), s.squad) : c.who)}</b></li>`),   // v3.33
        ...(x.line ? [`<li>${ok(!!x.line.text)} line <code>${esc(x.line.node)}</code> → <b>${esc(x.line.text || '—')}</b> <small>(${esc(x.line.why)})</small></li>`] : []),   // v3.33: the first node's winning variant
        ...x.conds.map(c => `<li style="padding-left:${c.depth * 16 + 4}px">${ok(c.ok)} <code>${esc(c.text)}</code>${c.actual !== undefined ? ` → <b>${esc(c.actual)}</b>` : ''}</li>`),
        !x.conds.length ? `<li>${ok(true)} ${esc(L.t('dbg.st.noConds'))}</li>` : '',
      ].join('');
      const kids = s.squad.map(p => `<option value="${p.id}"${p.id === kid ? ' selected' : ''}>${esc(squadName(p, s.squad))}</option>`).join('');
      why = `<fieldset class="dbg-why" id="dbg-st-why"><legend>${esc(L.t('dbg.st.why', { id: r.id, d: s.calendar.date }))} — <b id="dbg-st-would">${x.would ? 'WOULD FIRE' : 'BLOCKED'}</b></legend>
        <label>$kid <select id="dbg-st-kid">${kids}</select></label><ul class="dbg-st-conds">${lines}</ul>
        <span class="dbg-logbtns"><button class="btn" type="button" data-cheat="st:fire">${L.t('dbg.st.fire')}</button></span></fieldset>`;
    }
    const kv = o => Object.entries(o || {}).map(([k, v]) => `${esc(k)}=${esc(String(v))}`).join(' · ') || '—';
    const q = st.queue.map(x => `${x.id} (${x.kind}, ${x.due}${x.fb ? ', fallback' : ''})`).join(' · ') || '—';
    const sc = st.sched.map(x => `${x.id} @ ${x.at}${x.from ? ' ← ' + x.from : ''}`).join(' · ') || '—';
    return `<div class="dbg-story" id="dbg-story">
      <div class="dbg-cheat"><span class="dbg-logbtns"><button class="btn" type="button" data-cheat="st:reset">${L.t('dbg.st.reset')}</button>
        <button class="btn" type="button" data-cheat="st:export">${L.t('dbg.st.export')}</button></span>
        <span>${esc(L.t('dbg.st.state', { d: s.calendar.date, n: s.chronicle.length, sc: st.today.scenes, no: st.today.notes }))}</span>
        <span class="dbg-logbtns"><input type="date" id="dbg-st-date" value="${isoAdd(s.calendar.date, 7)}"><button class="btn" type="button" data-cheat="st:goto">${L.t('dbg.st.goto')}</button></span>
        <span>${esc(L.t('dbg.st.gotoD'))}</span></div>
      <div class="dbg-scroll"><table class="dbg-pairs" id="dbg-st-rules"><thead><tr><th>id</th><th>name</th><th>trigger</th><th>insert</th><th>fired</th><th>n</th><th>dates</th><th>queue</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${why}
      <p class="dbg-st-kv" id="dbg-st-sift"><b>SIFT</b> ${esc((st.found || []).filter(f => f.s === s.season).map(f => `${f.id}${f.noted ? '✎' : ''} ${f.who.map(id => s.player(id) ? squadName(s.player(id), s.squad) : id).join('+') || 'team'} ${f.d}`).join(' · ') || '—')}
        <button class="btn" type="button" data-cheat="st:sift">SIFT now</button></p>
      <p class="dbg-st-kv" id="dbg-st-roles"><b>ROLES</b> ${st.rolesSeason === s.season ? '' : '(not cast this season) '}${esc((STORY_SCHEMA.roles || []).map(r => { const id = st.roles?.[r.id]; return `${r.id} → ${id == null ? (r.id in (st.roles || {}) ? '∅ orphaned / nobody' : '—') : s.player(id) ? squadName(s.player(id), s.squad) : id}`; }).join(' · ') || '—')}
        <button class="btn" type="button" data-cheat="st:recast">Recast roles</button></p>
      ${this.artHTML()}
      <p class="dbg-st-kv" id="dbg-st-kv"><b>flags</b> ${kv(st.flags)}<br><b>counters</b> ${kv(st.counts)}<br><b>queue</b> ${esc(q)}<br><b>scheduled</b> ${esc(sc)}</p></div>`;
  }
  /** v3.34 part 3: ART — the shown pictures this season (date, place, file, tier, why), tiers count, today's screens, reset artSeen. */
  artHTML() {
    const s = this.ui.state, st = StoryRules.st(s), from = ArtPick.seasonFrom(s);
    const log = (st.artLog || []).filter(x => x.d >= from), n = { base: 0, mood: 0, rare: 0 };
    for (const x of log) if (x.t in n) n[x.t]++;
    const scr = st.artDay ? ['office', 'locker', 'pitch'].map(p => `@${p} ${String(st.artDay[p] || '—').replace('assets/', '')}`).join(' · ') : '—';
    const rows = log.slice(-12).reverse().map(x => `<tr><td>${esc(x.d)}</td><td>@${esc(x.p)}</td><td>${esc(x.img.replace('assets/', ''))}</td><td class="${x.t === 'rare' ? 'hi' : ''}">${esc(x.t)}</td><td>${esc(x.why)}</td></tr>`).join('');
    return `<fieldset class="dbg-why" id="dbg-st-art"><legend><b>ART</b> base ${n.base} · mood ${n.mood} · rare ${n.rare} · last rare ${esc(st.rareLast || '—')}</legend>
      <small>screens today: ${esc(scr)}</small>
      ${rows ? `<table class="dbg-pairs"><thead><tr><th>date</th><th>place</th><th>file</th><th>tier</th><th>why</th></tr></thead><tbody>${rows}</tbody></table>` : `<p>${esc('— no cutscene / dialogue art shown this season')}</p>`}
      <span class="dbg-logbtns"><button class="btn" type="button" data-cheat="st:artreset">Reset artSeen</button></span></fieldset>`;
  }
  /** v3.32: Go to date — Quick Sim fast-forward (the `reference` script answers windows); stops at the date, a story cutscene, the end or the season end. */
  gotoDate(target) {
    const ui = this.ui, s = ui.state;
    if (!target || target <= s.calendar.date || s.phase === 'seasonEnd' || s.noSquad) return false;
    this.close();
    this.goto = { target, n: 0 };
    const done = () => { this.goto = null; ui.autoPolicy = null; ui.renderAll(); };
    const tick = () => {
      const g = this.goto; if (!g) return;
      if (ui.storyRules.playing || ui.story.cutscene.isOpen || s.over) { done(); return; }   // a story scene: stop here, it plays
      const busy = ui.cal.running || ui.events.view.autoT || (s.phase === 'calendar' && s.pendingEvent);
      if (!busy) {
        if (s.calendar.date >= g.target || s.phase === 'seasonEnd' || ++g.n > 2000) { done(); return; }
        ui.autoSim({ policy: 'reference' });
      }
      setTimeout(tick, 20);
    };
    tick();
    return true;
  }
  /** v3.32: the chronicle + story state as .json (for the editor's test situation later). */
  exportChronicle() {
    const s = this.ui.state;
    this.ui.download(`yam-chronicle-s${s.season}-${s.calendar.date}.json`, JSON.stringify({ v: 2, date: s.calendar.date, season: s.season, seasonStart: s.seasonStartDate?.() || null, facts: s.facts(true), now: s.snapFacts(), story: s.story, chron: s.chronicle }, null, 1), 'application/json');
  }

  /** v3.4 → v3.26: the duel-by-duel log of the last match (kept in memory only, not in the save). */
  get log() { return this.ui.lastMatchLog || null; }
  exportLog(kind) {
    const g = this.log; if (!g) return;
    const base = `yam-log-md${g.md}-${String(g.opponent).replace(/[^\w]+/g, '_').toLowerCase()}`;
    if (kind === 'json') this.ui.download(base + '.json', JSON.stringify(g, null, 1), 'application/json');
    else this.ui.download(base + '.csv', MatchEngine.traceCsv(g.trace, g.teams.map(t => t.name)), 'text/csv');
  }
  cheat(id) {
    const ui = this.ui, s = ui.state, eng = ui.engine && !ui.engine.finished ? ui.engine : null;
    if (id === 'energy') {
      for (const p of s.squad) {
        p.dyn.condition = 100;
        if (eng?.energy.has(p.id)) { eng.energy.set(p.id, 100); eng.tired.delete(p.id); }
      }
      this.msg = L.t('dbg.doneEnergy', { n: s.squad.length });
    } else if (id === 'maxms') {
      for (const p of s.squad) { p.dyn.morale = 100; p.dyn.sharpness = 100; }
      this.msg = L.t('dbg.doneMs', { n: s.squad.length });
    } else if (id === 'force') {
      s.cheats = { ...(s.cheats || {}), forceWin: !s.cheats?.forceWin };
      this.msg = L.t('dbg.doneForce', { s: L.t(s.cheats.forceWin ? 'dbg.forceOn' : 'dbg.forceOff') })
        + (s.cheats.forceWin && eng ? ' ' + L.t('dbg.forceLive') : '');
    } else if (id === 'autosim') {   // v2.5: the old non-stop calendar (Match Practice on training days)
      if (eng || ui.events.active || ui.cal.running || s.phase !== 'calendar') { this.msg = L.t('dbg.busy'); this.render(); return; }
      this.close(); ui.autoSim(); return;
    } else if (id === 'ap') {
      s.weekState().ap++;   // v3.13: weekly wallet
      this.msg = L.t('dbg.doneAp', { n: s.ap });
    } else if (id === 'world') {   // v3.14: dev tool — force (or clear) this week's school / city event
      const e = s.forceWorldEvent(document.getElementById('dbg-world')?.value || null);
      this.msg = L.t('dbg.doneWorld', { e: e ? L.t('world.name.' + e.id) + ' · ' + e.days.join(', ') : L.t('dbg.worldNone') });
      if (ui.planner?.isOpen) ui.planner.render();
    } else if (id === 'tutreset') {   // v3.30
      ui.tutorial.reset();
      this.msg = L.t('dbg.tutDone');
    } else if (id.startsWith('tutmode:')) {
      ui.tutorial.setMode(id.slice(8));
      this.msg = L.t('dbg.tutMode') + ': ' + id.slice(8);
    } else if (id === 'money') {
      s.addMoney(500);
      this.msg = L.t('dbg.doneMoney', { b: money(s.budget) });
    } else if (id === 'events') {
      ui.events.enabled = !ui.events.enabled;
      s.excusesOff = !ui.events.enabled;   // v2.8: morning requests follow the same switch
      this.msg = L.t('dbg.events') + ': ' + L.t(ui.events.enabled ? 'dbg.forceOn' : 'dbg.forceOff');
    } else if (id === 'clashforce') {   // v3.27: a conflict event for the chosen pair (playtesting)
      if (eng || ui.events.active || ui.cal.running) { this.msg = L.t('dbg.busy'); this.render(); return; }
      const key = document.getElementById('dbg-clash-pair')?.value, eid = document.getElementById('dbg-clash-ev')?.value || 'clash';
      const cast = s.debugClashCast(eid === 'fightmum' ? 'fight' : eid, key || null);
      if (!cast) { this.msg = L.t('dbg.busy'); this.render(); return; }
      this.close();
      if (eid === 'fightmum') s.fightFacts(cast.kid, cast.b, s.calendar.date);   // (the mum asks about a fight: make one up)
      ui.events.fire(eid, s.calendar.date, { cast: eid === 'fightmum' ? { kid: cast.b, b: cast.kid } : cast });
      return;
    } else if (id.startsWith('st:')) {   // v3.32 STORY tab
      const R = StoryRules, a = id.slice(3);
      if (a.startsWith('sel:')) { this.stRule = a.slice(4); this.render(); return; }
      if (a === 'reset') { const st = R.st(s); st.fired = {}; st.queue = []; st.today = null; this.msg = L.t('dbg.st.resetDone'); }
      else if (a === 'sift') { const n = s.siftScan().length; s.save(); this.msg = `SIFT: +${n}`; }   // v3.34
      else if (a === 'artreset') { const st = R.st(s); st.artSeen = {}; st.artLast = {}; st.rareLast = null; st.artLog = []; st.artDay = null; s.save(); this.ui.renderAll(); this.msg = 'ART: reset'; }   // v3.34 part 3
      else if (a === 'recast') { const r = s.castRoles(); s.save(); this.msg = `ROLES: ${Object.values(r).filter(Boolean).length}/${Object.keys(r).length}`; }   // v3.34 CASTING
      else if (a === 'export') { this.exportChronicle(); this.msg = L.t('dbg.st.exported', { n: s.chronicle.length }); this.render(); return; }
      else if (a === 'goto') {
        if (eng || ui.events.active || ui.cal.running || s.phase !== 'calendar') { this.msg = L.t('dbg.busy'); this.render(); return; }
        if (!this.gotoDate(document.getElementById('dbg-st-date')?.value)) { this.msg = L.t('dbg.busy'); this.render(); }
        return;
      } else if (a === 'fire') {
        const r = R.rule(this.stRule);
        if (!r || eng || ui.events.active || ui.cal.running || ui.storyRules.playing) { this.msg = L.t('dbg.busy'); this.render(); return; }
        const kid = document.getElementById('dbg-st-kid')?.value || this.stKid, q = R.debugItem(s, r.id, { kid, a: kid, b: s.squad.find(p => p.id !== kid)?.id || null });
        if (q.kind === 'scene') { this.close(); ui.storyRules.play(q); return; }
        R.note(s, r, q.ctx, q.cast); R.finish(s, q, { scene: false });
        this.msg = L.t('dbg.st.fired', { id: r.id });
      }
    } else if (id.startsWith('fire:')) {
      if (eng || ui.events.active || ui.cal.running) { this.msg = L.t('dbg.busy'); this.render(); return; }
      this.close();
      const eid = id.slice(5), ev = ui.events.find(eid);
      if (ev?.silent) { ev.apply(s, s.calendar.date); s.save(); ui.renderAll(); return; }   // v3.22: poolleak (no dialogue)
      const top = eid === 'scoutpoach' ? [...s.squad].sort((a, b) => b.overall - a.overall)[0] : null;   // v3.22: the queue normally names him
      ui.events.fire(eid, s.calendar.date, top ? { cast: { kid: top.id } } : {});
      return;
    }
    s.save();
    ui.renderAll();
    if (eng) ui.renderLive(eng);
    this.render();
  }
}
