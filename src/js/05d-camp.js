/* =========================================================
   v3.31 CAMP — recruitment through the preseason camp (game state). Spec: project doc claude/spec-v3.31-lager.md.
   Sat 21 Aug (phase 'arrival'): CAMP.ARRIVE kids of the poster pool come to the desk in its seeded order (twin pair 1 together),
   all of them join the squad at once; CAMP.LATE latecomers turn up at half-time of the first internal match.
   Until the registration every preseason Saturday is an internal match "Bibs vs Shirts" (both sides our kids, the event stays a
   'friendly' of the calendar, matchContext().intra). The coach cuts kids in person / by phone and registers CAMP.MIN–MAX of them.
   state.camp = { open, arrived: { id: date }, order, late, lateDone, cut: [{ id, name, number, date, how, who, avg }],
     registered: null | { date, ids }, deadline, games: [{ date, score, rows, pencil, late }], news: [], gems: { loud, quiet } }
   No Math.random anywhere here: the arrivals, the gems, the latecomers and the phone calls are seeded.
   ========================================================= */
GameState.isGhost = p => !!p && typeof p.id === 'string' && p.id.startsWith('ghost');
/** Where his "About me" points on the pitch (the internal-match split): GK (hands), DEF, MID or ATT; nothing → MID. */
GameState.noteLine = p => {
  const n = p?.yardNotes || (typeof DraftView !== 'undefined' ? DraftView.notes(p) : []);
  if (n.includes('hands')) return 'GK';
  for (const k of n) {
    if (k === 'tackle' || k === 'strong') return 'DEF';
    if (k === 'pass' || k === 'engine') return 'MID';
    if (k === 'shot' || k === 'dribble' || k === 'pace') return 'ATT';
  }
  return 'MID';
};
GameState.median = list => { const a = [...list].sort((x, y) => x - y); return a.length ? (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : 0; };
GameState.statDiff = (full, h1) => { const out = {}; for (const k of Object.keys(full || {})) out[k] = (full[k] || 0) - (h1?.[k] || 0); return out; };

const CampMixin = {
  /* ---------- the trial day ---------- */
  /** Who comes on 21 Aug: { arrive: [CAMP.ARRIVE ids in desk order], late: [CAMP.LATE ids], gems: { loud, quiet }, raised }.
      The poster pool's own seeded order; a twin of pair 1 who came brings his brother (the last non-twin stays at home);
      the latecomers from the rest of the pool (seeded 'camp#' + world, no twins); then the two gems (see DESIGN.md "Camp");
      v3.31.1: then the keeper guarantee (no GK archetype among the 16 → the best free GK by the Save composite). */
  campPlan({ guarantee = true } = {}) {   // guarantee: false = the v3.31 plan (smoke: the other worlds' arrivals are unchanged)
    const w = this.globalPlayers, byId = id => w.find(p => p.id === id), pool = [...(this.draft?.pool || [])];
    const twin = id => !!byId(id)?.twinId;
    const arrive = pool.slice(0, CAMP.ARRIVE);
    for (const id of [...arrive]) {
      const t = byId(id)?.twinId;
      if (!t || arrive.includes(t) || !pool.includes(t)) continue;
      for (let i = arrive.length - 1; i >= 0; i--) if (!twin(arrive[i])) { arrive.splice(i, 1); break; }
      arrive.splice(arrive.indexOf(id) + 1, 0, t);
    }
    const rest = pool.filter(id => !arrive.includes(id) && !twin(id)), r = seeded('camp#' + GameState.worldSeedOf(w));
    const late = [];
    while (late.length < CAMP.LATE && rest.length) late.push(rest.splice(Math.floor(r() * rest.length), 1)[0]);
    // the gems: never highlighted. loud = the free agent with the best current fit and a middling growth room; quiet = a 13-year-old
    // with a big room and average skills (the free agents' median overall). Not among the 18 → he takes the place of the last
    // non-twin at the desk (not a latecomer: two gem latecomers every game would be a tell).
    const free = w.filter(p => p.teamId === 'free_agent' && !p.twinId), room = p => p.psych.potential, fit = p => Math.max(...Object.values(roleFit(p)));
    const loud = free.filter(p => room(p) >= CAMP.GEM.LOUD_ROOM[0] && room(p) <= CAMP.GEM.LOUD_ROOM[1]).sort((a, b) => fit(b) - fit(a) || (a.id < b.id ? -1 : 1))[0] || null;
    const all = [...arrive, ...late];
    const place = (id, keep) => {
      if (all.includes(id)) return;
      for (let i = arrive.length - 1; i >= 0; i--) if (!twin(all[i]) && !keep.includes(all[i])) { all[i] = id; return; }
    };
    if (loud) place(loud.id, []);
    const med = GameState.median(free.map(p => p.overall)), near = (a, b) => Math.abs(a.overall - med) - Math.abs(b.overall - med) || (a.id < b.id ? -1 : 1);
    const age13 = p => p && p !== loud && !p.twinId && p.bio.age === CAMP.GEM.QUIET_AGE;
    let quiet = free.filter(p => age13(p) && room(p) >= CAMP.GEM.QUIET_ROOM[0]).sort(near)[0] || null, raised = null;
    if (!quiet) {   // nobody like that in the world: one 13-year-old of the 18 (else of the free agents) gets the room
      quiet = all.map(byId).filter(age13).sort(near)[0] || free.filter(age13).sort(near)[0] || null;
      if (quiet) raised = quiet.id;
    }
    if (quiet) place(quiet.id, loud ? [loud.id] : []);
    // v3.31.1 the keeper guarantee: no GK archetype among the 16 → the free agent with the GK archetype and the best Save composite
    // (not a twin, not already among the 18) takes the place of the last non-twin, non-gem kid at the desk. His "About me" is untouched.
    let keeper = null;
    const gems = [loud?.id, quiet?.id].filter(Boolean);
    if (guarantee && !all.slice(0, arrive.length).some(id => byId(id)?.archetype === 'GK')) {
      const gk = free.filter(p => p.archetype === 'GK' && !all.includes(p.id)).sort((a, b) => b.rating('Save') - a.rating('Save') || (a.id < b.id ? -1 : 1))[0];
      for (let i = arrive.length - 1; gk && i >= 0; i--) if (!twin(all[i]) && !gems.includes(all[i])) { all[i] = gk.id; keeper = gk.id; break; }
    }
    return { arrive: all.slice(0, arrive.length), late: all.slice(arrive.length), gems: { loud: loud?.id || null, quiet: quiet?.id || null }, raised, keeper };
  },
  /** The wait is over / ?nointro: phase 'arrival', the plan is drawn once and saved with the draft (a reload shows the same kids). */
  enterArrival() {
    this.phase = 'arrival';
    if (!this.draft) return;
    if (!this.draft.camp) {
      this.draft.camp = this.campPlan();
      const q = this.draft.camp.raised && this.globalPlayers.find(p => p.id === this.draft.camp.raised);
      if (q) q.psych.potential = Math.max(q.psych.potential, CAMP.GEM.QUIET_RAISE);
    }
    for (const id of [...this.draft.camp.arrive, ...this.draft.camp.late]) {   // v3.31.1: before the desk shows "About me" (the market lies less)
      const p = this.globalPlayers.find(x => x.id === id);
      if (p && !p.campFrom) p.campFrom = this.campFromOf(p);
    }
  },
  /** v3.31.1: the place a 21 Aug kid came from — the chosen place with his highest poster factor (a tie → seeded). */
  campFromOf(p, places = this.poster?.places || ['school', 'garages']) {
    const f = { school: GameState.posterWeight(p, ['school']), garages: GameState.posterWeight(p, ['garages']), market: GameState.posterWeight(p, ['market']) };
    const set = [...places].sort(), top = Math.max(...set.map(k => f[k])), best = set.filter(k => Math.abs(f[k] - top) < 1e-9);
    return best.length > 1 ? best[Math.floor(seeded('campfrom#' + p.id)() * best.length)] : best[0];
  },
  /** The arrival kids in desk order (Player objects). */
  campArrivals() { const c = this.draft?.camp; return c ? c.arrive.map(id => this.globalPlayers.find(p => p.id === id)).filter(Boolean) : []; },
  /** [ ON THE PITCH ]: everyone who came joins the squad (shirts in arrival order, no tags, the tallest in goal), the yard notes
      become clues, the bonds start; the internal match of the trial day (event fr0) starts at once (everyone is here). */
  finishArrival() {
    if (this.phase !== 'arrival' || !this.draft?.camp) return false;
    const plan = this.draft.camp, date = this.calendar.date, byId = id => this.globalPlayers.find(p => p.id === id);
    this.squad = plan.arrive.map((id, i) => { const p = byId(id); p.teamId = 'player_team'; p.number = i + 1; p.tag = null; p.refreshPortrait(); return p; });
    const keeper = [...this.squad].sort((a, b) => b.bio.height - a.bio.height)[0];
    this.lineup = [keeper.id, ...this.squad.filter(p => p !== keeper).slice(0, 10).map(p => p.id)];
    for (const p of this.squad) { p.energy = 100; this.addYardClues(p, date); }
    this.initBonds(date);
    this.draftBondNotes(date);
    this.camp = { open: true, arrived: Object.fromEntries(plan.arrive.map(id => [id, date])), order: [...plan.arrive, ...plan.late], late: [...plan.late],
      lateDone: null, cut: [], registered: null, deadline: isoAdd(this.leagueStartDate(), -1), games: [], news: [], gems: { ...plan.gems }, start: date, keeper: plan.keeper || null };
    this.camp.nb = this.campNewbiePlan();   // v3.31.1 word of mouth
    this.draft = null;
    if (!this.calendar.events.some(e => e.id === 'fr0')) {   // the trial day's internal match (the calendar stays sorted by date)
      this.calendar.events.push({ id: 'fr0', type: 'friendly', fr: 0, opp: null, date, done: false, intra: true });
      this.calendar.events.sort((a, b) => a.date.localeCompare(b.date));
    }
    this.phase = 'matchday';
    const d = this.dayState();
    d.briefed = true;
    d.locker = { done: true, revealed: true, absent: {}, checked: [], request: null, posRequest: null, capRequest: null };
    this.addDiary({ date, key: 'camp.diary.arrive', vars: { n: this.squad.length }, cls: 'ev' });
    this.save();
    return true;
  },
  /** Half-time of the first internal match: the latecomers join the camp (shirts 17, 18, …). Returns the new kids. */
  campLateJoin(mode) {
    const c = this.camp;
    if (!c || c.lateDone) return [];
    const date = this.calendar.date, taken = new Set(this.squad.map(p => p.number)), out = [];
    let n = 1;
    for (const id of c.late) {
      const p = this.globalPlayers.find(x => x.id === id);
      if (!p || p.teamId !== 'free_agent') continue;
      while (taken.has(n)) n++;
      p.teamId = 'player_team'; p.number = n; taken.add(n); p.tag = null; p.refreshPortrait(); p.energy = 100;
      this.squad.push(p); c.arrived[id] = date; out.push(p);
      this.signal('kid.join', { kid: id });   // v3.32
      this.addYardClues(p, date);
    }
    if (out.length) this.campBondsFor(c.late, date);   // their yard / school / twin links (the same seeded table; nothing else changed on the trial day)
    c.lateDone = { date, mode };
    this.addDiary({ date, key: mode === 'play' ? 'camp.late.play' : 'camp.late.watch', vars: { s: { list: out.map(p => ({ pid: p.id })) } }, cls: 'ev' });
    this.save();
    return out;
  },

  /** The starting bonds of kids who joined late (latecomers, v3.31.1 newcomers): the v3.25 seeded table, only their pairs are added. */
  campBondsFor(ids, date) {
    const keep = this.bonds || {};
    this.initBonds(date);
    const fresh = this.bonds;
    this.bonds = keep;
    for (const [k, e] of Object.entries(fresh)) if (!keep[k] && k.split('|').some(id => ids.includes(id))) keep[k] = e;
  },

  /* ---------- v3.31.1 word of mouth: newcomers in weeks 1–2 ---------- */
  /** Lazy upgrades of a v3.31 camp save: campFrom of every camp kid, the newcomer plan (only if weeks 1–2 are still on). */
  campEnsure() {
    const c = this.camp;
    if (!c?.open) return;
    for (const p of this.squad) if (!p.campFrom) p.campFrom = this.campFromOf(p);
    c.start ||= Object.values(c.arrived || {}).sort()[0] || this.calendar.date;
    if (!c.nb) c.nb = this.campNewbiePlan();
  },
  /** The weekdays of camp weeks 1–2 (Mon 23 Aug – Fri 3 Sep for the 21 Aug trial day). */
  campNewbieWindow(c = this.camp) { return [isoAdd(c.start, CAMP.NEWBIE_DAYS[0]), isoAdd(c.start, CAMP.NEWBIE_DAYS[1])]; },
  /** How many newcomers and on which days (seeded('newbie#' + world), distinct weekdays, sorted). */
  campNewbiePlan(c = this.camp) {
    const [a, b] = this.campNewbieWindow(c), days = [];
    for (let d = a; d <= b; d = isoAdd(d, 1)) { const w = new Date(d + 'T00:00:00Z').getUTCDay(); if (w >= 1 && w <= 5) days.push(d); }
    const n = CAMP.NEWBIES + ((this.poster?.places || []).includes('market') ? CAMP.NEWBIES_MARKET : 0), r = seeded('newbie#' + GameState.worldSeedOf(this.globalPlayers)), pick = [];
    while (pick.length < n && days.length) pick.push(days.splice(Math.floor(r() * days.length), 1)[0]);
    return { n, days: pick.sort(), seen: [], sat: [] };
  },
  /** The k-th newcomer: the place (CAMP.UNPICKED → the place not chosen on the map, else one of the chosen), then a free agent weighted
      by that place's poster factor. Never a twin, a kid who was here (cut, left, refused) or one already in the camp. → { id, from } | null */
  campNewbieDraw(k) {
    const c = this.camp, r = seeded('newbie#' + GameState.worldSeedOf(this.globalPlayers) + '#' + k);
    const picked = [...(this.poster?.places || ['school', 'garages'])].sort(), un = POSTER.PLACES.map(x => x.id).filter(x => !picked.includes(x));
    const x = r(), from = un.length && x < CAMP.UNPICKED ? un[Math.floor(r() * un.length)] : picked[Math.floor(r() * picked.length)];
    const was = new Set([...(c.order || []), ...c.cut.map(x => x.id), ...c.nb.seen.map(x => x.id), ...c.nb.sat.map(x => x.id)]);
    const cand = this.globalPlayers.filter(p => p.teamId === 'free_agent' && !p.twinId && !was.has(p.id)).map(p => ({ p, w: GameState.posterWeight(p, [from]) }));
    if (!cand.length) return null;
    let y = r() * cand.reduce((a, q) => a + q.w, 0), i = 0;
    while (i < cand.length - 1 && (y -= cand[i].w) > 0) i++;
    return { id: cand[i].p.id, from };
  },
  /** Training day roll call: a newcomer who is due (his day has come, ≤ 1 a day, weeks 1–2, before the registration) turns up in the
      locker room → lk.newbie = { id, k, done }. No room (PEAK, the "Saturday" kids counted) → he doesn't come. */
  campNewbieRoll(date) {
    const c = this.camp;
    if (!c?.open || c.registered || !c.nb) return null;
    const nb = c.nb, [a, b] = this.campNewbieWindow(c);
    if (date < a || date > b || nb.seen.some(x => x.date === date) || nb.seen.length >= nb.days.filter(d => d <= date).length) return null;
    const k = nb.seen.length;
    if (this.squad.length + nb.sat.length >= CAMP.PEAK) { nb.seen.push({ k, id: null, date, ans: 'full' }); return null; }
    const d = this.campNewbieDraw(k);
    if (!d) { nb.seen.push({ k, id: null, date, ans: 'none' }); return null; }
    const p = this.globalPlayers.find(x => x.id === d.id);
    p.campFrom = d.from;
    nb.seen.push({ k, id: d.id, date, ans: null, from: d.from });
    return { id: d.id, k, done: false };
  },
  /** Today's newcomer in the locker room (Player) or null. */
  campNewbieToday() {
    const n = this.today?.locker?.newbie;
    return n && !n.done ? this.globalPlayers.find(p => p.id === n.id) || null : null;
  },
  /** He joins the camp now: the next shirt number, his yard notes → clues, his bonds; today he is here. */
  campJoin(p, date = this.calendar.date) {
    const c = this.camp;
    p.teamId = 'player_team'; p.number = Math.max(0, ...this.squad.map(q => q.number)) + 1; p.tag = null; p.energy = 100; p.refreshPortrait();
    this.squad.push(p); c.arrived[p.id] = date; if (!c.order.includes(p.id)) c.order.push(p.id);
    this.signal('kid.join', { kid: p.id });   // v3.32
    this.addYardClues(p, date);
    this.campBondsFor([p.id], date);
  },
  /** "Yes, get changed" (yes) / "Come on Saturday" (sat) / "No, we're full" (no). */
  campNewbieAnswer(ans) {
    const lk = this.today?.locker, n = lk?.newbie, p = this.campNewbieToday();
    if (!p || !['yes', 'sat', 'no'].includes(ans)) return false;
    const date = this.calendar.date, e = this.camp.nb.seen.find(x => x.id === p.id);
    n.done = true; if (e) e.ans = ans;
    if (ans === 'yes') { this.campJoin(p, date); this.addDiary({ date, key: 'camp.nb.d.yes', vars: { k: { pid: p.id } }, cls: 'ev' }); }
    else if (ans === 'sat') { this.camp.nb.sat.push({ id: p.id, date }); this.addDiary({ date, key: 'camp.nb.d.sat', vars: { k: { name: p.name } }, cls: 'ev' }); }
    else this.addDiary({ date, key: 'camp.nb.d.no', vars: { k: { name: p.name } }, cls: 'ev' });
    this.save();
    return true;
  },
  /** The internal match's roll call: the "Come on Saturday" kids turn up with CAMP.COME_SAT (seeded) — the rest never come. */
  campSatArrive(date) {
    const nb = this.camp?.nb;
    if (!nb?.sat.length) return;
    for (const x of nb.sat) {
      const p = this.globalPlayers.find(q => q.id === x.id);
      const ok = p && p.teamId === 'free_agent' && this.squad.length < CAMP.PEAK && seeded('newbie#sat#' + x.id + '#' + x.date)() < CAMP.COME_SAT;
      const e = nb.seen.find(y => y.id === x.id);
      if (ok) { this.campJoin(p, date); if (e) e.came = date; this.addDiary({ date, key: 'camp.nb.d.came', vars: { k: { pid: p.id } }, cls: 'ev' }); }
      else { if (e) e.came = false; if (p) this.addDiary({ date, key: 'camp.nb.d.nocame', vars: { k: { name: p.name } }, cls: 'ev' }); }
    }
    nb.sat = [];
  },

  /* ---------- internal matches ---------- */
  /** A preseason Saturday is an internal match until the season registration (fr0 on the trial day always). */
  campIntra(ev) { return !!ev && ev.type === 'friendly' && (!!ev.intra || (!!this.camp?.open && !this.camp.registered)); },
  /** Keeper candidate: tag GK, the yard note "hands", or he stood in goal in an internal match. */
  campKeeperCand(p) {
    if (!p) return false;
    const notes = p.yardNotes || (typeof DraftView !== 'undefined' ? DraftView.notes(p) : []);
    return p.tag === 'GK' || notes.includes('hands') || (this.camp?.games || []).some(g => g.rows.some(r => r.id === p.id && r.gk));
  },
  /** Formation slots for a side of `list.length` kids (list[0] in goal): outfield slots are dropped from the biggest line first
      (DEF, MID, ATT on a tie, one forward kept); kids go to the slots their "About me" points to. → 11 ids or null (empty shirt). */
  campSlots(list) {
    const slots = this.slots(), keep = slots.map(() => true);
    let cnt = slots.length;
    while (cnt > list.length) {
      const lines = ['DEF', 'MID', 'ATT'].map(l => ({ l, n: slots.filter((s, i) => keep[i] && s.line === l).length })).filter(x => x.n > (x.l === 'ATT' ? 1 : 0)).sort((a, b) => b.n - a.n);
      if (!lines.length) break;
      const i = slots.map((s, j) => j).reverse().find(j => keep[j] && slots[j].line === lines[0].l);
      keep[i] = false; cnt--;
    }
    const res = slots.map(() => null), rest = list.slice(1);
    res[0] = list[0]?.id || null;
    for (const pass of [true, false]) slots.forEach((s, i) => {
      if (!i || !keep[i] || res[i]) return;
      const k = rest.findIndex(p => !pass || GameState.noteLine(p) === s.line);
      if (k >= 0) res[i] = rest.splice(k, 1)[0].id;
    });
    return res;
  },
  /** The split for today's internal match: the kids present (locker), keepers by "hands" (else the tallest), the rest by the line
      their "About me" points to, snake-drafted A B B A … → equal sides; an odd kid out sits. Short of 22 → empty shirts. */
  campSplit(present) {
    const kids = [...present].sort((a, b) => a.number - b.number), n = Math.min(11, Math.floor(kids.length / 2));
    const gkScore = p => (p.tag === 'GK' ? 4 : 0) + (GameState.noteLine(p) === 'GK' ? 2 : 0) + ((this.camp?.games || []).some(g => g.rows.some(r => r.id === p.id && r.gk)) ? 1 : 0);
    const gks = n ? [...kids].sort((a, b) => gkScore(b) - gkScore(a) || b.bio.height - a.bio.height || a.number - b.number).slice(0, 2) : [];
    const li = { DEF: 0, MID: 1, ATT: 2, GK: 1 };
    const out = kids.filter(p => !gks.includes(p)).sort((a, b) => li[GameState.noteLine(a)] - li[GameState.noteLine(b)] || b.bio.height - a.bio.height || a.number - b.number);
    const A = gks[0] ? [gks[0]] : [], B = gks[1] ? [gks[1]] : [];
    out.forEach((p, i) => ((i % 4 === 0 || i % 4 === 3) ? A : B).push(p));
    const extra = [];
    while (A.length > n) extra.push(A.pop());
    while (B.length > n) extra.push(B.pop());
    return { sides: [this.campSlots(A), this.campSlots(B)], extra: extra.map(p => p.id), n };
  },
  /** Today's internal match prep (dayState().camp): the split of the kids present, swaps used, pencil per half. Drawn (and kept for
      the day) only after the locker roll call — before it a preview that is not stored (yesterday's absences may still stand).
      Fewer than CAMP.MIN_SIDE a side → `cancelled`: no internal match today. */
  campPrep() {
    const d = this.dayState();
    if (d.camp) return d.camp;
    const lk = d.locker, present = this.squad.filter(p => p.available && !(lk?.absent || {})[p.id]);
    const sp = this.campSplit(present);
    const cp = { sides: sp.sides, extra: sp.extra, n: sp.n, swaps: 0, half: 1, pencil: { 1: [], 2: [] }, gk: sp.sides.map(x => x[0]).filter(Boolean), ...(sp.n < CAMP.MIN_SIDE ? { cancelled: true } : {}) };
    if (!lk?.done) return cp;
    d.camp = cp;
    this.save();
    return d.camp;
  },
  /** Too few kids for an internal match: the day closes without one (a diary line), nothing else happens. */
  campCancelMatch() {
    const ev = this.nextMatchEvent();
    this.lastReport = { intra: true, cancelled: true, friendly: true, md: null, fr: ev?.fr ?? 0, opponent: CAMP.SIDES[1], venue: 'home', gf: 0, ga: 0, result: null, coh: null, events: [], ht: null, instant: true, talk: 'none', totals: [], poss: 50, motm: null, players: [] };
    if (ev) ev.intra = true;
    this.phase = 'post';
    this.notebookUnlocked = false;
    this.save();
  },
  /** Where a kid stands in the prep: { side, slot } (side 2 = sitting out) or null. */
  campWhere(id, cp = this.dayState().camp) {
    if (!cp) return null;
    for (const s of [0, 1]) { const i = cp.sides[s].indexOf(id); if (i >= 0) return { side: s, slot: i }; }
    return cp.extra.includes(id) ? { side: 2, slot: cp.extra.indexOf(id) } : null;
  },
  /** Swap two kids between the sides / positions (or with the kid sitting out). ≤ CAMP.SWAPS before kick-off and again at half-time. */
  campSwap(a, b) {
    const cp = this.dayState().camp;
    if (!cp || a === b) return 'camp.swap.none';
    if (cp.swaps >= CAMP.SWAPS) return 'camp.swap.limit';
    const wa = this.campWhere(a, cp), wb = this.campWhere(b, cp);
    if (!wa || !wb) return 'camp.swap.none';
    const at = w => (w.side === 2 ? cp.extra : cp.sides[w.side]);
    at(wa)[wa.slot] = b; at(wb)[wb.slot] = a;
    cp.swaps++;
    for (const s of [0, 1]) if (cp.sides[s][0] && !cp.gk.includes(cp.sides[s][0])) cp.gk.push(cp.sides[s][0]);
    this.save();
    return null;
  },
  /** Pencil: ≤ CAMP.PENCIL kids per half (Quick Sim: the pre-match pick covers the whole match). true = marked now. */
  campPencil(id, half = this.dayState().camp?.half || 1) {
    const cp = this.dayState().camp;
    if (!cp || !this.player(id)) return false;
    const l = cp.pencil[half] ||= [], i = l.indexOf(id);
    if (i >= 0) { l.splice(i, 1); this.save(); return false; }
    if (l.length >= CAMP.PENCIL) return false;
    l.push(id); this.save();
    return true;
  },
  /** The internal match is over: counters for everyone who played (camp.games), clues for the pencilled kids only, energy and
      sharpness as after a match, morale unchanged, knocks ≤ CAMP.KNOCK_DAYS, bonds +1 for neighbours inside a side. */
  campMatchEnd(eng, { instant = false } = {}) {
    const c = this.camp, date = this.calendar.date, cp = this.dayState().camp || { pencil: { 1: [], 2: [] }, gk: [] }, ev = this.nextMatchEvent();
    const [A, B] = eng.sides, real = id => !String(id).startsWith('ghost') && this.player(id);
    const subIn = new Map(eng.subs.map(x => [x.in, x.minute])), subOut = new Map(eng.subs.map(x => [x.out, x.minute]));
    const sideOf = id => (A.players.some(p => p.id === id) ? 0 : B.players.some(p => p.id === id) ? 1 : A.all.some(p => p.id === id) ? 0 : 1);
    const ids = [...eng.everPlayed].filter(real);
    const rows = ids.map(id => {
      const st = { ...eng.stats.get(id) };
      return { id, side: sideOf(id), min: (subOut.get(id) ?? 90) - (subIn.get(id) ?? 0), gk: cp.gk.includes(id) || eng.lineOf.get(id) === 'GK', ...st, rating: +matchRating(st).toFixed(1) };
    });
    const pen = instant ? [...new Set([...(cp.pencil[1] || []), ...(cp.pencil[2] || [])])] : null;
    const p1 = instant ? pen : (cp.pencil[1] || []), p2 = instant ? pen : (cp.pencil[2] || []);
    const used = new Set(), marked = [...new Set([...p1, ...p2])].filter(id => ids.includes(id));
    for (const id of marked) {
      const p = this.player(id), full = eng.stats.get(id), h1 = eng.htStats?.get(id) || MatchEngine.blankStats();
      const st = p1.includes(id) && p2.includes(id) ? full : p1.includes(id) ? h1 : GameState.statDiff(full, h1);
      this.addClue(p, rollClue(p, { date, source: 'camp', ref: date, stats: st, used }));
    }
    c.games.push({ date, score: [A.score, B.score], rows, pencil: marked, late: c.lateDone?.date === date ? c.lateDone.mode : null });
    this.applyLiveFatigue(eng);
    for (const p of this.squad) {
      const played = eng.everPlayed.has(p.id);
      const sh = !played ? SHARPNESS.UNUSED : subIn.has(p.id) || eng.subbedOff.has(p.id) ? SHARPNESS.SUB : SHARPNESS.PLAYED;
      p.dyn.sharpness = clamp(p.dyn.sharpness + sh, 0, 100);
    }
    for (const side of eng.sides) for (const p of side.all) {
      const own = real(p.id) && this.player(p.id); if (!own) continue;
      if (eng.st(p).red) this.addDiary({ date, key: 'sus.redFr', vars: { k: { pid: own.id } }, cls: 'ev' });
      if (eng.injured.has(p.id) && Math.random() < EVENTS_CFG.KNOCK_TO_INJURY) {
        own.injuryDays = Math.max(own.injuryDays, Math.min(CAMP.KNOCK_DAYS, this.capInjury(rnd(...EVENTS_CFG.KNOCK_DAYS), date)));
        this.addDiary({ date, key: 'inj.match', vars: { k: { pid: own.id }, d: own.injuryDays }, cls: 'ev' });
      }
    }
    if (this.bonds) for (const side of eng.sides) {   // neighbours inside a side, like a training
      const lineup = side.entries.map(e => e.p.id);
      for (const [i, j] of bondNeighbours(side.formation)) { const a = lineup[i], b = lineup[j];
        if (real(a) && real(b) && eng.everPlayed.has(a) && eng.everPlayed.has(b)) this.addBond(a, b, BOND.TRAIN, null, date); }
    }
    this.lastReport = { intra: true, friendly: true, md: null, fr: ev?.fr ?? 0, opponent: CAMP.SIDES[1], home: CAMP.SIDES[0], venue: 'home', gf: A.score, ga: B.score, result: null,
      coh: null, events: eng.matchEvents.map(e => ({ ...e })), ht: eng.htScore || null, instant: !!eng.instant, talk: 'none',
      totals: [eng.teamTotals(0), eng.teamTotals(1)].map(t => ({ shots: t.shots, onTarget: t.onTarget, passOk: t.passOk, passFail: t.passFail, yellow: t.yellow, red: t.red })),
      poss: Math.round(eng.possTicks[0] / ((eng.possTicks[0] + eng.possTicks[1]) || 1) * 100), motm: null, players: [] };
    if (ev) ev.intra = true;
    this.phase = 'post';
    this.notebookUnlocked = false;
    this.save();
    return c.games[c.games.length - 1];
  },
  /** "In camp: N matches, average rating". */
  campAvg(id) {
    const rows = (this.camp?.games || []).flatMap(g => g.rows.filter(r => r.id === id));
    return { n: rows.length, avg: rows.length ? +(rows.reduce((a, r) => a + r.rating, 0) / rows.length).toFixed(1) : null };
  },

  /* ---------- the cut: "Don't come any more" ---------- */
  /** Is he here today: in today's locker room (training / match) or he played today's internal match. */
  campHere(id, date = this.calendar.date) {
    if (!this.camp?.open || !this.player(id)) return false;
    const lk = this.today?.date === date ? this.today.locker : null;
    if (lk && !lk.absent[id] && this.player(id).available) return true;
    return this.camp.games.some(g => g.date === date && g.rows.some(r => r.id === id));
  },
  /** Why he can't be cut (i18n key) or null: not in the camp, fewer than CAMP.MIN would remain, no keeper candidate would remain;
      in person only if he is here today. */
  campCutBlock(id, how = null) {
    const p = this.player(id);
    if (!this.camp?.open || !p) return 'camp.cutNo.gone';
    if (this.squad.length - 1 < CAMP.MIN) return 'camp.cutNo.size';
    if (!this.squad.some(q => q !== p && this.campKeeperCand(q))) return 'camp.cutNo.gk';
    if (how === 'person' && !this.campHere(id)) return 'camp.cutNo.away';
    return null;
  },
  campReaction(p) { const R = CAMP.REACT; return p.psych.composure >= R.ACCEPT_COMPOSURE ? 'accept' : p.psych.passion >= R.ARGUE_PASSION && p.psych.discipline <= R.ARGUE_DISC ? 'argue' : 'upset'; },
  campCaller(p, date = this.calendar.date) { const x = seeded(date + '#call#' + p.id)(); return x < CAMP.CALL.kid ? 'kid' : x < CAMP.CALL.kid + CAMP.CALL.mum ? 'mum' : 'dad'; },
  campFriends(p) { return this.squad.filter(q => q !== p && this.bondV(p.id, q.id) >= CAMP.FRIEND); },
  /** The cut itself (0 AP). how = 'person' | 'phone'. Returns what the UI shows: { id, how, name, react, other | who, line, twin, twinStays }. */
  campCut(id, how) {
    if (this.campCutBlock(id, how)) return null;
    const p = this.player(id), date = this.calendar.date, out = { id, how, name: p.name };
    if (how === 'person') {
      out.react = this.campReaction(p);
      const others = this.squad.filter(q => q !== p).sort((a, b) => a.number - b.number);
      out.other = others[Math.floor(seeded(date + '#cutother#' + id)() * others.length)]?.name || null;   // "I'm no worse than {b}!"
      for (const q of this.campFriends(p)) if (this.campHere(q.id)) q.dyn.morale = clamp(q.dyn.morale + CAMP.HERE_MORALE, 0, 100);
      this.addRep('squad', CAMP.SQUAD);
    } else {
      out.who = this.campCaller(p, date);
      const poor = p.wealth === 'poor';
      out.line = out.who === 'kid' ? 'kid' : poor ? 'market' : out.who === 'mum' ? 'waited' : 'section';
      const d = out.who === 'kid' ? CAMP.PARENTS.kid : poor ? CAMP.PARENTS.poor : CAMP.PARENTS.parent;
      if (d) this.addRep('parents', d);
      const fr = this.campFriends(p).map(q => q.id);
      if (fr.length) this.camp.news.push({ id, name: p.name, due: isoAdd(date, 1), friends: fr });
    }
    const tw = p.twinId && this.player(p.twinId);
    this.campDrop(p, how, out.who || null);
    this.addDiary({ date, key: how === 'person' ? 'camp.cutd.person' : 'camp.cutd.phone', vars: { k: { name: p.name } }, cls: 'ev' });
    if (tw) {   // v3.25 shared fate: his brother goes with him (50 %), else takes it hard — never below CAMP.MIN or without a keeper
      if (seeded('twinleave#' + id + '#' + date)() < (this.twinLeaveForce ?? TWINS.LEAVE_P) && !this.campCutBlock(tw.id)) {
        this.campDrop(tw, 'twin', null); out.twin = tw.id;
        this.addDiary({ date, key: 'camp.cutd.twin', vars: { k: { name: tw.name } }, cls: 'ev' });
      } else { tw.dyn.morale = clamp(tw.dyn.morale + TWINS.LEAVE_MORALE, 0, 100); out.twinStays = tw.id; }
    }
    this.save();
    return out;
  },
  /** Out of the camp → a free agent of the world (not the v2.9 expel: no Parents −10 / Squad −5, no expel list). */
  campDrop(p, how, who) {
    const avg = this.campAvg(p.id);
    this.removeFromSquad(p, 'free_agent', { mates: false });
    if (this.today?.camp && this.phase === 'matchday') delete this.today.camp;   // before kick-off: today's split is drawn again (never during a live match)
    this.camp.cut.push({ id: p.id, name: p.name, number: p.number, date: this.calendar.date, how, who, avg });
  },
  /** The morning after a phone cut: his friends heard (morale −2, a line for the briefing). Called from the daily hook. */
  campDaily(date) {
    const c = this.camp;
    if (!c?.news?.length) return;
    const due = isoAdd(date, 1);
    for (const n of c.news.filter(x => x.due <= due)) {
      const fr = n.friends.map(id => this.player(id)).filter(Boolean);
      for (const q of fr) q.dyn.morale = clamp(q.dyn.morale + CAMP.NEWS_MORALE, 0, 100);
      if (fr[0]) this.addDiary({ date: n.due, key: 'camp.news', vars: { a: { pid: fr[0].id }, b: { name: n.name } }, cls: 'ev' });
    }
    c.news = c.news.filter(x => x.due > due);
  },

  /* ---------- the season registration ---------- */
  campRegisterBlock(ids) {
    if (!this.camp?.open) return 'camp.reg.no.closed';
    const set = [...new Set(ids)].filter(id => this.player(id));
    if (set.length < CAMP.MIN || set.length > CAMP.MAX) return 'camp.reg.no.size';
    if (!set.some(id => this.campKeeperCand(this.player(id)))) return 'camp.reg.no.gk';
    return null;
  },
  /** Final: the others leave as free agents (no Parents penalty; their friends who stay: morale −2), the remaining Saturdays are
      friendlies, the league and the table open. */
  campRegister(ids) {
    if (this.campRegisterBlock(ids)) return false;
    const date = this.calendar.date, keep = new Set(ids.filter(id => this.player(id))), leave = this.squad.filter(p => !keep.has(p.id));
    const sad = new Set();
    for (const p of leave) for (const q of this.campFriends(p)) if (keep.has(q.id)) sad.add(q);
    for (const p of leave) this.campDrop(p, 'reg', null);
    for (const q of sad) q.dyn.morale = clamp(q.dyn.morale + CAMP.REG_MORALE, 0, 100);
    for (const x of this.camp.nb?.sat || []) { const p = this.globalPlayers.find(q => q.id === x.id); if (p) this.addDiary({ date, key: 'camp.nb.d.nocame', vars: { k: { name: p.name } }, cls: 'ev' }); }   // v3.31.1
    if (this.camp.nb) this.camp.nb.sat = [];
    this.camp.registered = { date, ids: [...keep] };
    this.camp.open = false;
    this.camp.news = [];
    if (this.today?.camp) delete this.today.camp;
    const gone = this.lineup.some(id => !this.player(id));
    if (gone || new Set(this.lineup).size !== this.lineup.length) this.lineup = this.squad.slice(0, 11).map(p => p.id);
    this.addDiary({ date, key: 'camp.reg.diary', vars: { n: keep.size, m: leave.length }, cls: 'hl' });
    this.save();
    return true;
  },
  /** Fri before matchday 1: the registration is a blocker of the day (it can't be skipped). */
  campDeadlineDue(date = this.calendar?.date) { return !!this.camp?.open && !!date && date >= this.camp.deadline; },
  /** Cut kids who can come back (still free agents), the best average rating first. */
  campReturnable() {
    return (this.camp?.cut || []).filter(x => x.how !== 'reg' && this.globalPlayers.some(p => p.id === x.id && p.teamId === 'free_agent'))
      .sort((a, b) => (b.avg?.avg ?? 0) - (a.avg?.avg ?? 0) || a.number - b.number);
  },
  /** At the deadline with fewer than CAMP.MIN in the camp: bring a cut kid back, no penalty. */
  campReturn(id) {
    if (!this.campDeadlineDue() || this.squad.length >= CAMP.MIN) return false;
    const x = this.campReturnable().find(r => r.id === id), p = x && this.globalPlayers.find(q => q.id === id);
    if (!p) return false;
    const taken = new Set(this.squad.map(q => q.number));
    let n = p.number || 1; while (taken.has(n)) n++;
    p.teamId = 'player_team'; p.number = n; p.energy = 100;
    this.squad.push(p);
    this.signal('kid.join', { kid: p.id, back: true });   // v3.32
    this.camp.cut = this.camp.cut.filter(r => r !== x);
    this.addDiary({ date: this.calendar.date, key: 'camp.back', vars: { k: { pid: p.id } }, cls: 'ev' });
    this.save();
    return true;
  },
};
for (const k of Object.keys(CampMixin)) GameState.prototype[k] = CampMixin[k];
