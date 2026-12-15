/* =========================================================
   v3.32 "Chronicle" — the chronicle and the facts (GameState mixin). Spec: claude/spec-v3.32-hronika.md §2.3–2.4.
   state.chron = [{ d, t, ...data }] — compact entries written with the same names as the story signals (t: 'match.end',
     'kid.injury', 'rep.change' …). Reset in newSeason; capped at STORY_RT.CHRON_MAX (rep.change entries go first).
   state.story = { fired: { ruleId: [dates] }, flags: {}, counts: {}, queue: [], sched: [], said: {} } — the rules runtime state
     (filled by the executor, 11q-story-rules.js). Kept across seasons. Old saves: empty (= nothing has fired).
   facts() → a flat object over STORY_SCHEMA.facts (scope 'game'), cached per date, dropped on every chron().
   factOf(kidId, key) / pairFact(a, b, key) → one kid / pair fact; fact(key, of) resolves any key incl. the history families.
   Hidden kid attributes are never facts: only bands (kid.wealth, pair.band). Reading facts never changes the state.
   v3.32 part 3 — signals: signal(type, ctx) = one chronicle entry (ids, not objects; time.* are not chronicled) + the runtime hook
     GameState.onSignal (set by 11q-story-rules.js; until then a no-op). Signals never throw into gameplay and use no RNG.
     timeTick() fires time.date / time.week / time.month once per new date (story.day); time.month waits for KASSA when it is due.
     scanHealth() turns injuryDays transitions into kid.injury / kid.return (story.hurt = { kidId: firstDay }), so every source of
     an injury (training, match, events, DEBUG) is covered by calling it at the few points where days / matches / events end.
   ========================================================= */
GameState.onSignal = null;   // (state, type, ctx) — the rules runtime plugs in here
GameState.TIME_SIGNALS = ['time.date', 'time.window', 'time.week', 'time.month'];
/** v3.34 part 6: weekly fact snapshots (story.snaps) for StorySim (05j): the last MAX Mondays (~a season). */
const StorySnap = { MAX: 60, kidKeys: () => STORY_SCHEMA.facts.filter(f => f.scope === 'kid' && !f.id.startsWith('kid.story.') && f.id !== 'kid.injuriesSeason' && f.id !== 'kid.role').map(f => f.id) };
GameState.freshStory = () => ({ fired: {}, flags: {}, counts: {}, queue: [], sched: [], said: {}, hurt: {}, day: null, monthPending: null, today: null, found: [], siftNote: null, roles: {}, rolesSeason: null, snaps: [],
  artSeen: {}, artLast: {}, rareLast: null, artLog: [], artDay: null });   // v3.34 part 2: the art pick journal
/** Lazy migration: anything missing or broken → empty. */
GameState.validStory = s => {
  const o = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {}, a = v => Array.isArray(v) ? v : [];
  if (!s || typeof s !== 'object') return GameState.freshStory();
  return { fired: o(s.fired), flags: o(s.flags), counts: o(s.counts), queue: a(s.queue), sched: a(s.sched), said: o(s.said),
    hurt: o(s.hurt), day: typeof s.day === 'string' ? s.day : null, monthPending: typeof s.monthPending === 'string' ? s.monthPending : null,
    today: s.today && typeof s.today.d === 'string' ? { d: s.today.d, scenes: +s.today.scenes || 0, notes: +s.today.notes || 0 } : null,
    found: a(s.found).filter(f => f && typeof f.id === 'string' && typeof f.key === 'string' && Array.isArray(f.who)),   // v3.34 SIFT
    siftNote: typeof s.siftNote === 'string' ? s.siftNote : null,
    roles: Object.fromEntries(Object.entries(o(s.roles)).filter(([, v]) => v === null || typeof v === 'string')),   // v3.34 CASTING
    rolesSeason: Number.isFinite(s.rolesSeason) ? s.rolesSeason : null,
    snaps: a(s.snaps).filter(x => x && typeof x.d === 'string' && x.f && typeof x.f === 'object').slice(-StorySnap.MAX),   // v3.34 part 6
    artSeen: Object.fromEntries(Object.entries(o(s.artSeen)).filter(([, v]) => typeof v === 'string')),   // v3.34 part 2
    artLast: Object.fromEntries(Object.entries(o(s.artLast)).filter(([, v]) => typeof v === 'string')),
    rareLast: typeof s.rareLast === 'string' ? s.rareLast : null,
    artLog: a(s.artLog).filter(x => x && typeof x.d === 'string' && typeof x.img === 'string').slice(-ART.LOG_MAX),
    artDay: s.artDay && typeof s.artDay.d === 'string' ? s.artDay : null };
};
GameState.validChron = c => Array.isArray(c) ? c.filter(e => e && typeof e === 'object' && typeof e.t === 'string' && typeof e.d === 'string') : [];
/** The fact getters by id (scope 'game'). Every STORY_SCHEMA.facts game id must have one (smoke check). */
GameState.FACT_GET = {
  'date': s => s.calendar?.date || null,
  'weekday': s => s.calendar?.date ? weekKey(s.calendar.date) : 'mon',
  'month': s => s.calendar?.date ? Number(s.calendar.date.slice(5, 7)) : 1,
  'phase': (s, x) => s.noSquad || s.inPreseason() || !x.md && !x.leagueDone ? 'preseason' : s.phase === 'seasonEnd' || x.leagueDone ? 'break' : 'league',
  'md': (s, x) => x.md,
  'act': (s, x) => 1 + STORY_RT.ACT_MD.filter(m => x.md >= m).length,
  'time.season': s => s.calendar?.date ? SEASON_OF_MONTH[Number(s.calendar.date.slice(5, 7))] : 'summer',   // v3.34
  'time.daypart': () => 'day',   // v3.34: the rule's ctx.daypart (trigger) / a frame's daypart wins (StoryRules.value)
  'world.weather': s => s.calendar?.date ? weatherOn(s.calendar.date) : 'overcast',
  'team.mood': s => {   // v3.34 [П]: sunny = Squad ≥ 65 and average morale ≥ 60; stormy = Squad < 40 or morale < 40
    const sq = s.rep?.squad ?? REP.START, m = s.squad.length ? s.squad.reduce((a, p) => a + p.dyn.morale, 0) / s.squad.length : 50;
    return sq < ART_MOOD.STORMY || m < ART_MOOD.STORMY ? 'stormy' : sq >= ART_MOOD.SUNNY_SQUAD && m >= ART_MOOD.SUNNY_MORALE ? 'sunny' : 'cloudy';
  },
  'table.pos': s => s.league ? s.league.position(0) || 1 : 1,
  'form.winStreak': (s, x) => GameState.streak(x.res, r => r === 'W'),
  'form.lossStreak': (s, x) => GameState.streak(x.res, r => r === 'L'),
  'form.unbeaten': (s, x) => GameState.streak(x.res, r => r !== 'L'),
  'form.lossesLast4': (s, x) => x.res.slice(-4).filter(r => r === 'L').length,
  'form.goalsFor': (s, x) => x.gf,
  'form.goalsAgainst': (s, x) => x.ga,
  'rep.board': s => s.rep?.board ?? REP.START,
  'rep.parents': s => s.rep?.parents ?? REP.START,
  'rep.squad': s => s.rep?.squad ?? REP.START,
  'budget': s => Math.round(s.budget || 0),
  'ap': s => { const d = s.calendar?.date, w = s.week; return d && w && w.start >= weekStartOf(d) ? w.ap || 0 : 0; },   // no weekState(): reading must not create a week
  'squad.size': s => s.squad.length,
  'squad.injured': s => s.squad.filter(p => p.injuryDays > 0).length,
  'squad.avgMorale': s => s.squad.length ? Math.round(s.squad.reduce((a, p) => a + p.dyn.morale, 0) / s.squad.length) : 0,
  'squad.minMorale': s => s.squad.length ? Math.min(...s.squad.map(p => p.dyn.morale)) : 0,
  'squad.benchedLong': s => s.squad.filter(p => (p.benchStreak || 0) >= STORY_RT.BENCH_STREAK).length,
};
/** Kid facts: (state, player) → value. */
GameState.KID_FACT_GET = {
  'kid.morale': (s, p) => p.dyn.morale,
  'kid.injured': (s, p) => p.injuryDays > 0,
  'kid.inXI': (s, p) => s.lineup.includes(p.id),
  'kid.benchStreak': (s, p) => p.benchStreak || 0,
  'kid.goalsSeason': (s, p) => s.seasonStats?.[p.id]?.goals || 0,
  'kid.wealth': (s, p) => p.wealth,
  'kid.isCaptain': (s, p) => s.duties?.captain === p.id,
  'kid.injuriesSeason': (s, p) => s.chronicle.filter(e => e.t === 'kid.injury' && e.kid === p.id).length,   // v3.33
};
/** Pair facts: (state, idA, idB) → value. pair.band uses the shared v (not one kid's skewed view). */
GameState.PAIR_FACT_GET = {
  'pair.band': (s, a, b) => bondBand(s.bondV(a, b)),
  'pair.cause': (s, a, b) => s.bond(a, b)?.cause || 'none',
  'pair.clashes': (s, a, b) => s.chronicle.filter(e => (e.t === 'pair.clash' || e.t === 'pair.fight') && (e.a === a && e.b === b || e.a === b && e.b === a)).length,
};
/** The length of the run at the end of `res` where ok(r) holds. */
GameState.streak = (res, ok) => { let n = 0; for (let i = res.length - 1; i >= 0 && ok(res[i]); i--) n++; return n; };

const ChronicleMixin = {
  /** Append one chronicle entry (date = today unless data.d is given) and drop the facts cache. Does not save (the caller does). */
  chron(type, data = {}) {
    if (!type) return null;
    const c = this.chron_ || (this.chron_ = []);
    const e = { d: data.d || this.calendar?.date || '', t: type, ...data };
    e.d ||= this.calendar?.date || '';
    c.push(e);
    while (c.length > STORY_RT.CHRON_MAX) {
      const i = c.findIndex(x => x.t === 'rep.change');
      c.splice(i >= 0 ? i : 0, 1);
    }
    this._facts = null;
    return e;
  },
  /** v3.32: emit a story signal. ctx keys without '$' (kid, a, b, opp …); players are stored as ids. Returns the chronicle entry. */
  signal(type, ctx = {}) {
    try {
      const data = {};
      for (const [k, v] of Object.entries(ctx || {})) {
        if (v === undefined) continue;
        data[k] = v instanceof Player ? v.id : Array.isArray(v) ? v.map(x => x instanceof Player ? x.id : x) : v;
      }
      const e = type.startsWith('time.') ? null : this.chron(type, data);
      GameState.onSignal?.(this, type, data);
      if (type === 'match.end' && !data.friendly && this.leagueForm().leagueDone) this.siftScan?.();   // v3.34: the season's last look
      return e;
    } catch (err) { console.warn('story signal', type, err); return null; }
  },
  /** v3.32: the morning clock — time.* once per new date (catches up skipped dates, at most 62). Called by CalendarEngine.advanceDay (onMorning) and nextMorning(). */
  timeTick(date = this.calendar?.date) {
    const st = this.story || (this.story = GameState.freshStory());
    if (!date || this.noSquad) return;
    let d = st.day && st.day < date ? isoAdd(st.day, 1) : st.day ? null : date;
    if (st.day && isoDays(st.day, date) > 62) d = isoAdd(date, -62);
    for (; d && d <= date; d = isoAdd(d, 1)) {
      st.day = d;
      this.castRolesDue?.();   // v3.34 CASTING: the season's roles before the first time.date rule reads them
      this.signal('time.date', { date: d });
      if (weekKey(d) === 'mon') {
        this.signal('time.week', { week: weekStartOf(d) }); this.siftScan?.();   // v3.34 SIFT
        if (d === date) { st.snaps.push(this.snapFacts()); if (st.snaps.length > StorySnap.MAX) st.snaps.splice(0, st.snaps.length - StorySnap.MAX); }   // v3.34: for the editor's simulation
      }
      if (d.slice(8) === '01') {
        if (d === date && this.squad.length && this.fees?.month !== this.monthOf(d) && !this.moneyOff(d)) st.monthPending = d;   // after KASSA (confirmKassa fires it)
        else this.signal('time.month', { month: Number(d.slice(5, 7)) });
      }
    }
    this.scanHealth();
  },
  /** v3.32: kid.injury / kid.return from injuryDays transitions (idempotent; ids that left the squad are dropped silently). */
  scanHealth(date = this.calendar?.date) {
    const st = this.story || (this.story = GameState.freshStory()), h = st.hurt;
    const ids = new Set(this.squad.map(p => p.id));
    for (const id of Object.keys(h)) if (!ids.has(id)) delete h[id];
    for (const p of this.squad) {
      if (p.injuryDays > 0 && !h[p.id]) { h[p.id] = date; this.signal('kid.injury', { kid: p.id, days: p.injuryDays }); }
      else if (!(p.injuryDays > 0) && h[p.id]) { const from = h[p.id]; delete h[p.id]; this.signal('kid.return', { kid: p.id, daysOut: Math.max(0, isoDays(from, date)) }); }
    }
  },
  /** v3.32: old saves — today's injured kids are known (no kid.injury burst), the clock starts today. */
  storyAdopt() {
    const st = this.story;
    if (!st) return;
    st.day ||= this.calendar?.date || null;
    for (const p of this.squad) if (p.injuryDays > 0 && !st.hurt[p.id]) st.hurt[p.id] = this.calendar?.date || '';
  },
  /** The user team's league results so far (fixture order by matchday) + goals. */
  leagueForm() {
    const fx = (this.league?.fixtures || []).filter(f => (f.home === 0 || f.away === 0) && this.league.played(f)).sort((a, b) => a.md - b.md);
    const res = [], out = { res, gf: 0, ga: 0, md: fx.length, leagueDone: !!this.league && fx.length >= this.league.matchdays };
    for (const f of fx) {
      const our = f.home === 0 ? f.hg : f.ag, their = f.home === 0 ? f.ag : f.hg;
      out.gf += our; out.ga += their;
      res.push(our > their ? 'W' : our < their ? 'L' : 'D');
    }
    return out;
  },
  /** The flat facts summary (scope 'game'), cached for the current date until the next chron(). force = recompute. */
  facts(force = false) {
    const date = this.calendar?.date || '';
    if (!force && this._facts && this._facts.date === date) return this._facts.f;
    const x = this.leagueForm(), f = {};
    for (const def of STORY_SCHEMA.facts) if (def.scope === 'game') f[def.id] = GameState.FACT_GET[def.id](this, x);
    this._facts = { date, f };
    return f;
  },
  /** v3.34 part 6: the facts now, compact — { d, f: game facts, kk: kid fact ids, k: { kidId: [values in kk order] } }. Kid facts the
      simulation can rebuild (kid.story.*, kid.injuriesSeason, kid.role) are left out. */
  snapFacts() {
    const kk = StorySnap.kidKeys(), k = {};
    for (const p of this.squad) k[p.id] = kk.map(key => { const v = this.factOf(p.id, key); return typeof v === 'boolean' ? (v ? 1 : 0) : v; });
    return { d: this.calendar?.date || '', f: { ...this.facts(true) }, kk, k };
  },
  /** One kid fact (key 'kid.*'); null for an unknown kid or key. */
  factOf(kidId, key) {
    const p = this.squad.find(k => k.id === kidId), g = GameState.KID_FACT_GET[key];
    return p && g ? g(this, p) : null;
  },
  /** One pair fact (key 'pair.*'); null for a bad pair or key. */
  pairFact(a, b, key) {
    const g = GameState.PAIR_FACT_GET[key];
    return g && a && b && a !== b ? g(this, a, b) : null;
  },
  /** Any fact by key. `of` = a kid id (kid.*) or [a, b] (pair.*). History families: flag.x → bool, count.x → number,
      rule.<id>.fired → times, rule.<id>.daysAgo → days since the last time (−1 never), said.x → bool. Unknown → undefined. */
  fact(key, of = null) {
    if (key.startsWith('kid.')) return this.factOf(of, key);
    if (key.startsWith('pair.')) return Array.isArray(of) ? this.pairFact(of[0], of[1], key) : null;
    const st = this.story || GameState.freshStory();
    if (key.startsWith('flag.')) return !!st.flags[key.slice(5)];
    if (key.startsWith('count.')) return Number(st.counts[key.slice(6)]) || 0;
    if (key.startsWith('said.')) return !!st.said[key.slice(5)];
    const m = /^rule\.(.+)\.(fired|daysAgo)$/.exec(key);
    if (m) {
      const dates = Array.isArray(st.fired[m[1]]) ? st.fired[m[1]] : [];
      if (m[2] === 'fired') return dates.length;
      const last = dates[dates.length - 1];
      return last && this.calendar?.date ? daysBetween(last, this.calendar.date) : -1;
    }
    const f = this.facts();
    return key in f ? f[key] : undefined;
  },
};
for (const k of Object.keys(ChronicleMixin)) GameState.prototype[k] = ChronicleMixin[k];
/* state.chron: the array lives in chron_ so the name `chron` stays the method (s.chron(type, data)). */
Object.defineProperty(GameState.prototype, 'chronicle', { get() { return this.chron_ || (this.chron_ = []); }, set(v) { this.chron_ = GameState.validChron(v); this._facts = null; } });
